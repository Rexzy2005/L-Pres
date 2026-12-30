import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { permitted } from "./routes";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const secure=()=>process.env.VERCEL==="1";
const backend=()=>!secure()&&process.env.LPRES_CI_LIVE==="1"?
  "http://127.0.0.1:8011/api/v1/ilms":"https://lpres-ilms-api.onrender.com/api/v1/ilms";
const acces="lpres_session_access",refres="lpres_session_refresh";
const token=z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const issued=z.object({accessToken:token,refreshToken:token,session:z.record(z.unknown()).optional()});
const publicAuth=new Set(["POST /auth/login","POST /auth/register","POST /auth/invitations/accept",
  "GET /auth/recovery/availability","POST /auth/recovery/request","POST /auth/recovery/complete"]);
const tokenIssuers=new Set(["/auth/login","/auth/refresh","/auth/invitations/accept"]);
const clearPaths=new Set(["/auth/logout","/auth/logout-all","/auth/recovery/complete"]);
const requestSchema=z.object({path:z.string().max(2048),method:z.enum(["GET","POST","PUT","PATCH","DELETE"]),data:z.unknown().optional()});
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const c=(maxAge:number)=>({httpOnly:true,secure:secure(),sameSite:"strict" as const,path:"/api/ilms-live",maxAge});
const errors:Record<number,string>={400:"Check the request and try again.",401:"Sign in to continue.",
  403:"This action is not available to your account.",404:"No matching resource was found.",409:"The record changed or is already in that state.",
  413:"Choose a file under 4 MB.",415:"This file type is not supported.",422:"Check the fields and try again.",
  429:"Too many attempts. Try again shortly.",503:"This service isn’t available right now. Try again shortly."};
// Disclose only fixed, reviewed field guidance. Never reflect raw input, tracebacks,
// validation objects, credentials or arbitrary upstream detail to the browser.
const guidance=new Map<string,string>([
  ["The symptom onset may not be in the future","Approximate onset must be in the past. Check the date and local time."],
  ["Affected count exceeds the currently registered livestock","Number affected is greater than the registered size of this animal or group."],
  ["Value error, Mortality cannot exceed the affected count","Number of deaths cannot exceed number affected."],
  ["Provide a case note or decision reason","Enter notes explaining the action before saving."],
  ["Select a worker or an approved veterinary referral","Choose an extension worker or an approved veterinarian for this referral."],
  ["Select an active account with the appropriate local assignment","Choose an active participant assigned to this area."],
  ["Select a farmer in the specified local government area","Choose a farmer registered in the selected local government area."],
  ["Schedule the activity for a future date","Choose a future date and time for the activity."],
  ["Check farm details. Use at most 120 characters for the farm name and 100 for the community.","Use at most 120 characters for the farm name and 100 for the community."],
]);
async function failure(result:Response){
  if(result.status===422){
    const body=await result.json().catch(()=>null);
    const detail=Array.isArray(body?.detail)?body.detail[0]?.msg:body?.detail;
    const hint=typeof detail==="string"?guidance.get(detail):undefined;
    if(hint)return NextResponse.json({error:hint},{status:422,headers});
  }
  return error(result.status);
}
function error(status:number,clear=false){
  const response=NextResponse.json({error:errors[status]||errors[503]},{status:errors[status]?status:503,headers});
  if(clear){response.cookies.set(acces,"",c(0));response.cookies.set(refres,"",c(0));}
  return response;
}
function storeTokens(t:z.infer<typeof issued>){
  // Never send bearer or refresh credentials to frontend code.
  const result=NextResponse.json(t.session?{session:t.session}:{refreshed:true},{headers});
  result.cookies.set(acces,t.accessToken,c(900));
  result.cookies.set(refres,t.refreshToken,c(604800));
  return result;
}
async function ask(path:string,method:string,access?:string,data?:unknown){
  const file=data instanceof FormData;
  return await fetch(backend()+path,{method,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(55_000),
    headers:{Accept:"application/json",...(access?{Authorization:"Bearer "+access}:{}),
      ...(data!==undefined&&!file?{"Content-Type":"application/json"}:{})},body:data===undefined?undefined:file?data:JSON.stringify(data)});
}
export async function POST(request:NextRequest){
  if(process.env.NEXT_PUBLIC_ILMS_LIVE!=="true")return error(404);
  try{
    const origin=new URL(request.headers.get("origin")||"");
    if(origin.host!==request.headers.get("host")||(secure()&&origin.protocol!=="https:")||request.headers.get("sec-fetch-site")==="cross-site")return error(403);
  }catch{return error(403);}
  let path:string,method:string,data:unknown;
  const type=request.headers.get("content-type")||"";
  try{
    if(type.startsWith("multipart/form-data;")){
      const length=Number(request.headers.get("content-length")||0);
      if(length>4*1024*1024+4096)return error(413);
      const form=await request.formData();const file=form.get("file");
      if(!(file instanceof File)||file.size>4*1024*1024||form.getAll("file").length!==1)return error(413);
      const resourceId=z.string().uuid().parse(form.get("resource_id"));
      const resourceType=z.string().regex(/^[a-z_]{2,35}$/).parse(form.get("resource_type"));
      const clean=new FormData();clean.append("file",file);clean.append("resource_id",resourceId);clean.append("resource_type",resourceType);
      path="/files";method="POST";data=clean;
    }else if(type.split(";")[0]==="application/json"){
      if(Number(request.headers.get("content-length")||0)>32768)return error(413);
      const reader=request.body?.getReader();if(!reader)return error(400);const decoder=new TextDecoder();let raw="",count=0;
      for(;;){const {value,done}=await reader.read();if(done)break;count+=value.byteLength;if(count>32768){void reader.cancel();return error(413);}raw+=decoder.decode(value,{stream:true});}
      const envelope=requestSchema.parse(JSON.parse(raw+decoder.decode()));path=envelope.path;method=envelope.method;data=envelope.data;
    }else return error(415);
  }catch{return error(422);}
  const [pathname,query]=path.split("?",2);
  if(!/^\/[a-z0-9/%-]+$/i.test(pathname)||pathname.includes("//")||/%2f|%5c|%00/i.test(pathname)||path.includes("#")||/\s/.test(path))return error(404);
  const normalized=pathname+(query?"?"+new URLSearchParams(query).toString():"");
  const session=token.safeParse(request.cookies.get(acces)?.value).data;
  const refresh=token.safeParse(request.cookies.get(refres)?.value).data;
  try{
    if(pathname==="/auth/refresh"&&method==="POST"){
      if(session&&(await ask("/auth/me","GET",session)).ok)return NextResponse.json({refreshed:true},{headers});
      if(!refresh)return error(401,true);
      const result=await ask("/auth/refresh","POST",undefined,{refreshToken:refresh});
      return result.ok?storeTokens(issued.parse(await result.json())):error(result.status,result.status===401);
    }
    if(!permitted(method,pathname))return error(404);
    const publicRequest=publicAuth.has(method+" "+pathname);
    if(!publicRequest&&!session)return error(401);
    const result=await ask(normalized,method,publicRequest?undefined:session,method==="GET"||method==="DELETE"?undefined:data);
    if(!result.ok)return await failure(result);
    if(tokenIssuers.has(pathname))return storeTokens(issued.parse(await result.json()));
    if(pathname.endsWith("/download")||pathname.endsWith("/export")){
      const format=pathname.endsWith("/export")?"text/csv; charset=utf-8":"application/octet-stream";
      return new NextResponse(result.body,{headers:{...headers,"Content-Type":format,"Content-Disposition":"attachment"}});
    }
    const response=result.status===204?new NextResponse(null,{status:204,headers}):NextResponse.json(await result.json(),{status:result.status,headers});
    if(clearPaths.has(pathname)){response.cookies.set(acces,"",c(0));response.cookies.set(refres,"",c(0));}
    return response;
  }catch{return error(503);}
}
