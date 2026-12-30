import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { farmPages } from "@/components/ilms/live/farm-pages";
import { farmerApiBase, farmerPreviewEnabled } from "@/lib/farmer-preview-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const productionTransport = () => process.env.VERCEL === "1";
const accessName = "lpres_preview_access", refreshName = "lpres_preview_refresh";
const token = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const identity = z.object({ role: z.string(), id: z.string().uuid(), fullName: z.string(), onboardingComplete: z.boolean(),
  farmName: z.string().nullable(), lga: z.string().nullable(), community: z.string().nullable(),
  species: z.array(z.string()) });
const tokens = z.object({ accessToken: token, refreshToken: token, session: identity.optional() });
const label = z.string().trim().min(2).max(120);
const species = z.enum(["cattle","goats","sheep","poultry","pigs","rabbits","other"]);
const login = z.object({ phone: z.string().min(8).max(32), password: z.string().min(8).max(128) });
const uuid = z.string().uuid();
const key = z.string().uuid();
const noInput = z.object({}).default({});
const commandSchema = z.discriminatedUnion("action", [
  z.object({ action:z.literal("login"), input:login }),
  z.object({ action:z.literal("register"), input:login.extend({ fullName:label, acceptedPrivacy:z.literal(true) }) }),
  z.object({ action:z.literal("logout"), input:noInput }),
  z.object({ action:z.literal("session"), input:noInput }),
  z.object({ action:z.literal("onboarding"), input:z.object({farmName:label,lga:label,community:label,species:z.array(species).min(1).max(7)}) }),
  z.object({ action:z.literal("create-farm"), input:noInput }),
  z.object({ action:z.literal("farm"), input:z.object({farmId:uuid, offset:z.number().int().min(0).max(20000).optional()}) }),
  z.object({ action:z.literal("animal"), input:z.object({farmId:uuid, name:label, species, kind:z.enum(["individual","group"]), count:z.number().int().min(1).max(1000000), identifier:z.string().trim().max(100).optional(), other_species:z.string().trim().min(2).max(80).optional(), idempotency_key:key}) }),
  z.object({ action:z.literal("record"), input:z.object({farmId:uuid, animal_id:uuid, activity:z.enum(["weight","breeding"]), effective_on:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), quantity:z.string().regex(/^\d{1,8}(\.\d{1,3})?$/), note:z.string().trim().max(500).optional(), idempotency_key:key}) }),
]);

class Upstream extends Error {
  constructor(public status: number, message?: string) { super(message); }
}

async function api(path:string, method = "GET", session?:string, data?:unknown) {
  const response = await fetch(farmerApiBase()+path, {
    method, cache:"no-store", redirect:"error", signal:AbortSignal.timeout(70_000),
    headers: { Accept:"application/json", ...(session ? {Authorization:`Bearer ${session}`} : {}),
      ...(data === undefined ? {} : {"Content-Type":"application/json"}) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) throw new Upstream(response.status);
  return response.status === 204 ? null : await response.json() as unknown;
}

function cookieOptions(maxAge:number) {
  return { httpOnly:true, secure:productionTransport(), sameSite:"strict" as const, path:"/api/farmer-preview", maxAge };
}

function errorText(status:number) {
  switch(status) {
    case 401: return "Sign in with the right phone number and password.";
    case 403: return "This account or farm is not available in this farmer preview.";
    case 404: return "That record could not be found.";
    case 409: return "That change conflicts with an existing record. Refresh before trying again.";
    case 422: return "Check the fields and try again. Use an active animal and a date no later than today.";
    case 429: return "Too many attempts. Wait a little before trying again.";
    default: return "The backend didn’t respond. Render’s free service can take a minute to wake up. Try again shortly.";
  }
}

export async function POST(request:NextRequest) {
  if(!farmerPreviewEnabled()) return new NextResponse(null,{status:404});
  const headers = { "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" };
  let allowed=false;
  try {
    const origin = new URL(request.headers.get("origin") || "");
    allowed = origin.host === request.headers.get("host") && (origin.protocol === "https:" || !productionTransport())
      && request.headers.get("sec-fetch-site") !== "cross-site";
  } catch {}
  if(!allowed || request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return NextResponse.json({error:"Request not allowed."},{status:403,headers});
  const reader = request.body?.getReader();
  if(!reader) return NextResponse.json({error:"Missing request data."},{status:400,headers});
  let raw = "", n = 0;
  const decoder = new TextDecoder();
  try{
    for (;;) {
      const { value, done } = await reader.read();
      if(done) break;
      n += value.byteLength;
      if(n>8192) { void reader.cancel(); return NextResponse.json({error:"Request is too large."},{status:413,headers}); }
      raw += decoder.decode(value,{stream:true});
    }
    raw += decoder.decode();
  } catch { return NextResponse.json({error:"Request could not be read."},{status:400,headers}); }
  let command: z.infer<typeof commandSchema>;
  try{command=commandSchema.parse(JSON.parse(raw));}
  catch {return NextResponse.json({error:"Check the required fields."},{status:422,headers});}
  let access = token.safeParse(request.cookies.get(accessName)?.value).data;
  let refresh = token.safeParse(request.cookies.get(refreshName)?.value).data;
  let nextTokens: z.infer<typeof tokens>|undefined;
  const reply = (data:unknown, status=200, clear=false) => {
    const result=NextResponse.json(data,{status,headers});
    if (clear) {
      result.cookies.set(accessName,"",cookieOptions(0));
      result.cookies.set(refreshName,"",cookieOptions(0));
    } else if(nextTokens){
      result.cookies.set(accessName,nextTokens.accessToken,cookieOptions(900));
      result.cookies.set(refreshName,nextTokens.refreshToken,cookieOptions(604800));
    }
    return result;
  };
  async function renew(){
    if(!refresh) throw new Upstream(401);
    nextTokens=tokens.parse(await api("/auth/refresh","POST",undefined,{refreshToken:refresh}));
    access=nextTokens.accessToken;refresh=nextTokens.refreshToken;
  }
  async function authenticated(path:string,method="GET",data?:unknown){
    if (!access) await renew();
    try { return await api(path,method,access,data); }
    catch(error){
      if (!(error instanceof Upstream)||error.status!==401||!refresh||nextTokens) throw error;
      await renew();
      return api(path,method,access,data);
    }
  }
  try {
    if(command.action==="register"||command.action==="login"){
      const {phone,password}=command.input;
      if(command.action==="register") await api("/auth/register","POST",undefined,{...command.input,role:"farmer"});
      nextTokens=tokens.parse(await api("/auth/login","POST",undefined,{phone,password}));
      if(nextTokens.session?.role!=="livestock-farmer"){
        await api("/auth/logout","POST",nextTokens.accessToken).catch(()=>{});
        return reply({error:"This preview is for livestock farmer accounts."},403,true);
      }
      return reply({session:nextTokens.session});
    }
    if(command.action==="logout"){
      if(access||refresh){
        try{await authenticated("/auth/logout","POST");}
        catch(error){if(!(error instanceof Upstream)||error.status!==401)throw error;}
      }
      return reply({signedOut:true},200,true);
    }
    if (command.action==="session" && !access && !refresh) return reply({session:null});
    const me=identity.parse(await authenticated("/auth/me"));
    if(me.role!=="livestock-farmer") throw new Upstream(403);
    if(command.action==="onboarding") return reply({session:identity.parse(await authenticated("/profile/onboarding","PUT",{...command.input,provisionFirstFarm:true}))});
    const allRows=(path:string)=>farmPages<{id:string;active?:boolean;farm_type?:string}>(path,async url=>
      z.array(z.object({id:uuid,active:z.boolean().optional(),farm_type:z.string().optional()}).passthrough()).parse(await authenticated(url)),()=>request.signal.aborted);
    if(command.action==="session") {
      const farms=me.onboardingComplete?await allRows("/farms"):[];
      return reply({session:me,farms});
    }
    if(!me.onboardingComplete) throw new Upstream(403);
    if(command.action==="create-farm"){
      if(!me.farmName||!me.lga||!me.community) throw new Upstream(422);
      if((await allRows("/farms")).some(f=>f.farm_type==="livestock")) throw new Upstream(409);
      // Legacy profiles may predate automatic registration. Reuse the locked setup operation.
      await authenticated("/profile/onboarding","PUT",{farmName:me.farmName,lga:me.lga,
        community:me.community,species:me.species,provisionFirstFarm:true});
      const active=(await allRows("/farms")).filter(f=>f.active&&f.farm_type==="livestock");
      if(active.length!==1) throw new Upstream(409);
      return reply({farm:active[0]});
    }
    if(command.action==="farm"){
      const {farmId,offset=0}=command.input;
      const animals=await allRows(`/animals?farm_id=${farmId}&status=active`);
      const records=await authenticated(`/farms/${farmId}/records?limit=25&offset=${offset}`);
      return reply({animals,records});
    }
    const {farmId,...data}=command.input;
    if(command.action==="animal")
      return reply({animal:await authenticated(`/farms/${farmId}/animals`,"POST",data)});
    return reply({record:await authenticated(`/farms/${farmId}/records`,"POST",data)});
  } catch(error){
    const status=error instanceof Upstream&&[401,403,404,409,422,429].includes(error.status)?error.status:503;
    return reply({error:errorText(status)},status,status===401);
  }
}
