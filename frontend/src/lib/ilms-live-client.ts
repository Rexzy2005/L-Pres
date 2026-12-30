export type LiveActor = {
  id:string; fullName:string; phone:string; role:string; active:boolean;
  domainRole?:string|null; lga?:string|null; farmName?:string|null; community?:string|null;
  state?:string|null; jurisdiction:string[]; permissions:string[]; species:string[];
  onboardingComplete:boolean; organization?:string|null; phoneVerified?:boolean; language?:string|null;
  notificationPreferences?:{healthAdvisories:boolean;farmReminders:boolean;messages:boolean;exchangeUpdates:boolean;extensionUpdates:boolean};
};
export class LiveError extends Error {
  constructor(public status:number,msg:string){ super(msg); this.name="LiveError"; }
}
export const ilmsLiveEnabled = process.env.NEXT_PUBLIC_ILMS_LIVE === "true";
type Method = "GET"|"POST"|"PATCH"|"PUT"|"DELETE";
const gateway="/api/ilms-live";
let pendingRefresh:Promise<boolean>|undefined;
function json(path:string,method:Method,data?:unknown){
  return fetch(gateway,{method:"POST",cache:"no-store",credentials:"same-origin",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({path,method,data})});
}
function renew(){
  if(!pendingRefresh){
    const action=async()=>{const r=await json("/auth/refresh","POST");return r.ok;};
    const withLock=async():Promise<boolean> => typeof navigator!=="undefined"&&navigator.locks
      ? await navigator.locks.request("ilms-session-refresh",action) : await action();
    pendingRefresh=withLock().finally(()=>{
      pendingRefresh=undefined;
    });
  }
  return pendingRefresh;
}
async function send(request:()=>Promise<Response>,refresh=true,write=false){
  let r:Response;
  try{
    r=await request();
    if(r.status===401&&refresh&&await renew())r=await request();
  }catch{
    throw new LiveError(0,write?"No confirmation was received. Reconnect and check the record before retrying.":"Connection interrupted. Check your network and try again.");
  }
  if(!r.ok){
    const error=await r.json().catch(()=>null);
    const fallback=r.status>=500?"The service is temporarily unavailable. Please try again.":"The server did not accept the request.";
    const message=write&&r.status>=500?"The server could not confirm this change. Check the record before retrying.":typeof error?.error==="string"?error.error:fallback;
    throw new LiveError(r.status,message);
  }
  return r;
}
const authNoRetry=new Set(["/auth/login","/auth/register","/auth/invitations/accept","/auth/recovery/request","/auth/recovery/complete","/auth/recovery/availability"]);
export async function live<T=unknown>(path:string,{method="GET",data}:{method?:Method;data?:unknown}={}):Promise<T>{
  const r=await send(()=>json(path,method,data),!authNoRetry.has(path),method!=="GET");
  return (r.status===204?null:await r.json()) as T;
}
export async function liveBlob(path:string){
  return (await send(()=>json(path,"GET"))).blob();
}
export async function liveDownload(path:string,filename:string){
  const url=URL.createObjectURL(await liveBlob(path)),link=document.createElement("a");
  link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export async function liveUpload<T=unknown>(file:File,resourceType:string,resourceId:string):Promise<T>{
  if(file.size>4*1024*1024)throw new LiveError(413,"Choose a file under 4 MB.");
  const request=()=>{
    const data=new FormData();data.append("file",file);data.append("resource_type",resourceType);data.append("resource_id",resourceId);
    return fetch(gateway,{method:"POST",credentials:"same-origin",cache:"no-store",body:data});
  };
  return await (await send(request,true,true)).json() as T;
}
