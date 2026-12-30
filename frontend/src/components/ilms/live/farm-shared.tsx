"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { live } from "@/lib/ilms-live-client";
import { farmPages } from "./farm-pages";

export type Farm = {id:string; owner_id:string; name:string; community:string; district:string; farm_type:string; active:boolean; preferences:{species?:string[]}};
export type Species = {code:string; label:string; production_units:Record<string,string>};
export type Animal = {id:string; farm_id:string; species:string; name:string; kind:"group"|"individual"; status:string; group_id:string|null; unidentified_count:number; attributes:Record<string,string>};
export type FarmRecord = {id:string; farm_id:string; activity:string; animal_id:string|null; actor_id:string; effective_on:string; follow_up_on:string|null; quantity:string; unit:string|null; note:string|null; population_delta:number};
export type Stock = {id:string; name:string; unit:string; balance:string; reorder_level:string};
export type Ledger = {id:string; record_id:string; direction:string; amount:string; settled:string; outstanding:string; payment_status:string};
export type Transfer = {id:string; source_farm_id:string; target_farm_id:string; animal_id:string; received_animal_id:string|null; quantity:number; status:string; created_at:string};
export type Option = {value:string; label:string};
export type Submit = (data:FormData,key:string)=>Promise<void>;

export const card="min-w-0 bg-white p-4 sm:p-6";
export const input="min-h-11 min-w-0 w-full bg-[#f3f6f1] px-3 py-2.5 text-sm focus:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900";
export const button="inline-flex min-h-11 items-center justify-center gap-2 bg-[#244a35] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1b3b2a] disabled:cursor-not-allowed disabled:opacity-50";
export const secondary="inline-flex min-h-10 items-center justify-center gap-2 bg-[#e7eee5] px-3 py-2 text-sm font-semibold text-[#244a35] hover:bg-[#dce8d8] disabled:cursor-not-allowed disabled:opacity-50";
export const text=(data:FormData,key:string)=>String(data.get(key)??"").trim();
export const optional=(data:FormData,key:string)=>text(data,key)||undefined;
export const opt=(label:string,value=label)=>({label,value});
export const human=(value:string)=>value.replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());
export const formatDate=(str:string)=>new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"}).format(new Date(str.length===10?str+"T12:00:00Z":str));
export const money=(value:string|number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(Number(value));
export const today=()=>{const parts=new Intl.DateTimeFormat("en-NG",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Africa/Lagos"}).formatToParts(new Date());return ["year","month","day"].map(t=>parts.find(p=>p.type===t)?.value).join("-")};
export const err=(e:unknown)=>e instanceof Error?e.message:"The server could not complete that request.";
export function query(path:string,params:Record<string,string|number|undefined>){
 const search=new URLSearchParams();Object.entries(params).forEach(([k,v])=>{if(v!==undefined&&v!=="")search.set(k,String(v))});return path+(search.size?"?"+search:"");
}
function readPage<T>(path:string){return live<T>(path)}
function readAll<T extends {id:string}>(path:string,cancelled:()=>boolean){
 return farmPages<T>(path,url=>live<T[]>(url),cancelled);
}
export function useFarmChoices<T extends {id:string}>(path:string|null,revision:number){
 return useResource<T[]>(path,revision,readAll<T>);
}
export function useResource<T>(path:string|null,revision:number,read:(url:string,cancelled:()=>boolean)=>Promise<T> = readPage){
 const [result,setResult]=useState<{key:string; path:string; data?:T;error?:string}|null>(null);
 useEffect(()=>{if(!path)return;const key=path+":"+revision;let active=true;
  read(path,()=>!active).then(data=>{if(active)setResult({key,path,data})},e=>{if(active)setResult({key,path,error:err(e)})});
  return ()=>{active=false};
 },[path,revision,read]);
 const key=path+":"+revision;
 return {refreshing:!!path&&result?.path===path&&result.key!==key,data:result?.path===path?result.data:undefined,error:result?.key===key?result.error:undefined,loading:!!path&&result?.path!==path};
}
export function Field({label,children}:{label:string;children:ReactNode}){return <label className="grid min-w-0 gap-1.5 text-sm font-medium text-stone-800">{label}{children}</label>}
export function Box({title,children,aside}:{title:string;children:ReactNode;aside?:ReactNode}){return <section className={card}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold tracking-tight">{title}</h2>{aside}</div>{children}</section>}
export function Notice({children,error=false}:{children:ReactNode;error?:boolean}){return <p role={error?"alert":"status"} className={"rounded-xl p-3 text-sm "+(error?"bg-red-50 text-red-900":"bg-emerald-50 text-emerald-950")}>{children}</p>}
export function Loading({error,loading,children}:{error?:string;loading:boolean;children:ReactNode}){if(error)return <Notice error>{error}</Notice>;if(loading)return <Notice>Loading from the server…</Notice>;return <>{children}</>}
export function Empty({children}:{children:ReactNode}){return <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-600">{children}</p>}
export function Pager({offset,count,update,size=30,total}:{offset:number;count:number;update:(v:number)=>void;size?:number;total?:number}){
 const more=total===undefined?count>=size:offset+count<total;
 const limited=offset+size>100000;
 return (offset>0||more)&&<div className="mt-4 flex flex-wrap items-center gap-2">
  <button type="button" className={secondary} onClick={()=>update(Math.max(0,offset-size))} disabled={offset===0}>Previous</button>
  <span className="text-sm text-stone-600">Page {Math.floor(offset/size)+1}</span>
  <button type="button" className={secondary} onClick={()=>update(offset+size)} disabled={!more||limited}>Next</button>
  {more&&limited&&<span>Refine your filters to see later rows.</span>}
 </div>;
}
export function SaveForm({onSave,children,label="Save",success="Saved to the server.",disabled=false}:{onSave:Submit;children:ReactNode;label?:string;success?:string;disabled?:boolean}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[failure,setFailure]=useState("");
 const pending=useRef(false), attempt=useRef({hash:"",key:""});
 async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(pending.current)return;const values=new FormData(e.currentTarget);const hash=JSON.stringify(Array.from(values.entries()));
  if(hash!==attempt.current.hash||!attempt.current.key)attempt.current={hash,key:window.crypto.randomUUID()};
  setBusy(true);pending.current=true;setFailure("");setMessage("");
  try{await onSave(values,attempt.current.key);setMessage(success);attempt.current={hash:"",key:""}}
  catch(e){setFailure(err(e))}
  finally{pending.current=false;setBusy(false)}
 }
 return <form onSubmit={submit} className="grid gap-4"><fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">{children}</fieldset>{failure&&<Notice error>{failure}</Notice>}{message&&<Notice>{message}</Notice>}<div><button type="submit" className={button} disabled={busy||disabled}>{busy?"Saving…":label}</button></div></form>
}
