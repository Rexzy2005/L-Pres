import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { permitted } from "./routes";
import { cookiesFor,isReservedPitchLogin,upstream,type Dataset } from "./dataset";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
const secure=()=>process.env.VERCEL==="1";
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
function clearTokens(response:NextResponse,dataset:Dataset){
  const names=cookiesFor[dataset];
  response.cookies.set(names.access,"",c(0));
  response.cookies.set(names.refresh,"",c(0));
}
function error(status:number,clear?:Dataset){
  const response=NextResponse.json({error:errors[status]||errors[503]},{status:errors[status]?status:503,headers});
  if(clear)clearTokens(response,clear);
  return response;
}
function storeTokens(t:z.infer<typeof issued>,dataset:Dataset){
  // Keep credentials for distinct backends in separate HttpOnly cookies.
  const result=NextResponse.json(t.session?{session:t.session}:{refreshed:true},{headers});
  const names=cookiesFor[dataset];
  clearTokens(result,dataset==="pitch"?"live":"pitch");
  result.cookies.set(names.access,t.accessToken,c(900));
  result.cookies.set(names.refresh,t.refreshToken,c(604800));
  return result;
}
async function ask(base:string,path:string,method:string,access?:string,data?:unknown){
  const file=data instanceof FormData;
  return await fetch(base+path,{method,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(55_000),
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
  const publicRequest=publicAuth.has(method+" "+pathname);
  const pitchCookie=token.safeParse(request.cookies.get(cookiesFor.pitch.access)?.value).success||
    token.safeParse(request.cookies.get(cookiesFor.pitch.refresh)?.value).success;
  const dataset:Dataset=publicRequest
    ? (pathname==="/auth/login"&&isReservedPitchLogin(data)?"pitch":"live")
    : (pitchCookie?"pitch":"live");
  const names=cookiesFor[dataset], base=upstream(process.env,dataset);
  const session=token.safeParse(request.cookies.get(names.access)?.value).data;
  const refresh=token.safeParse(request.cookies.get(names.refresh)?.value).data;
  try{
    if(pathname==="/auth/refresh"&&method==="POST"){
      if(!base)return error(503);
      if(session&&(await ask(base,"/auth/me","GET",session)).ok)return NextResponse.json({refreshed:true},{headers});
      if(!refresh)return error(401,dataset);
      const result=await ask(base,"/auth/refresh","POST",undefined,{refreshToken:refresh});
      return result.ok?storeTokens(issued.parse(await result.json()),dataset):error(result.status,result.status===401?dataset:undefined);
    }
    if(!permitted(method,pathname))return error(404);
    if(!publicRequest&&!session)return error(401);
    if(!base)return error(503);
    const result=await ask(base,normalized,method,publicRequest?undefined:session,method==="GET"||method==="DELETE"?undefined:data);
    if(!result.ok)return error(result.status);
    if(tokenIssuers.has(pathname))return storeTokens(issued.parse(await result.json()),dataset);
    if(pathname.endsWith("/download")||pathname.endsWith("/export")){
      const format=pathname.endsWith("/export")?"text/csv; charset=utf-8":"application/octet-stream";
      return new NextResponse(result.body,{headers:{...headers,"Content-Type":format,"Content-Disposition":"attachment"}});
    }
    const response=result.status===204?new NextResponse(null,{status:204,headers}):NextResponse.json(await result.json(),{status:result.status,headers});
    if(clearPaths.has(pathname)){clearTokens(response,"live");clearTokens(response,"pitch");}
    return response;
  }catch{return error(503);}
}
