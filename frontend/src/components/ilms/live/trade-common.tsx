"use client";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { live } from "@/lib/ilms-live-client";

export const places=["Barkin Ladi","Bassa","Bokkos","Jos East","Jos North","Jos South","Kanam","Kanke","Langtang North","Langtang South","Mangu","Mikang","Pankshin","Qua'an Pan","Riyom","Shendam","Wase"];
export const options=(values:readonly string[])=>values.map(value=>({value,label:words(value)}));
export const words=(value:string)=>value.replace(/[_-]/g," ").replace(/^./,initial=>initial.toUpperCase());
export const box="rounded-2xl border border-[#dce7dc] bg-white p-4 shadow-sm sm:p-6";
export const primary="inline-flex min-h-11 w-fit items-center rounded-lg bg-[#28543c] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3f2c] disabled:opacity-50";
export const secondary="inline-flex min-h-11 w-fit items-center rounded-lg border border-[#d3dfd2] bg-white px-4 py-2 text-sm font-semibold text-[#25412e] hover:bg-[#eef4ec] disabled:opacity-50";
export const input="block min-h-11 w-full min-w-0 rounded-lg border border-[#cddace] bg-white px-3 py-2 text-sm";
export const grid="grid gap-3 sm:grid-cols-2";
export const n=(value:string|number|undefined|null)=>Number(value??0);
export const ngn=(value:string|number)=>new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(n(value));
export const day=(value:string)=>new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"}).format(new Date(value));
export const query=(values:Record<string,string|number|boolean|undefined>)=>new URLSearchParams(Object.entries(values).filter(([,v])=>v!==undefined&&v!=="").map(([k,v])=>[k,String(v)])).toString();
export type Page<T>={items:T[];limit?:number;offset?:number};
export const read=(d:FormData,name:string)=>String(d.get(name)??"").trim();
export const optional=(d:FormData,name:string)=>read(d,name)||null;

export function useData<T>(path:string|null,version=0){
 const [state,setState]=useState<{key:string;data?:T;error?:string}>({key:""});
 const key=path===null?"":path+"::"+version;
 useEffect(()=>{
  if(!path)return;
  let active=true;
  live<T>(path).then(data=>{if(active)setState({key,data})},error=>{if(active)setState({key,error:error instanceof Error?error.message:"Unable to load this information."})});
  return()=>{active=false};
 },[path,key]);
 return state.key===key?{data:state.data,error:state.error,loading:false}:{data:undefined,error:undefined,loading:path!==null};
}
export function Card({title,description,children}:{title:string;description?:string;children:ReactNode}){
 return <section className={box}><header className="mb-4"><h2 className="text-lg font-semibold text-[#233d29]">{title}</h2>{description&&<p className="mt-1 text-sm text-[#49624d]">{description}</p>}</header>{children}</section>;
}
export function Notice({error,loading,empty}:{error?:string;loading?:boolean;empty?:string}){
 if(error)return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>;
 if(loading)return <p role="status" className="rounded-lg bg-[#f0f4ef] p-3 text-sm">Loading from the server…</p>;
 return empty?<p className="rounded-lg bg-[#f0f4ef] p-3 text-sm text-[#49624d]">{empty}</p>:null;
}
export function Badge({value}:{value:string}){
 return <span className="rounded-full bg-[#e9f1e7] px-2.5 py-1 text-xs font-semibold text-[#25412e]">{words(value)}</span>;
}
export function Field({label,children}:{label:string;children:ReactNode}){
 return <label className="grid min-w-0 gap-1 text-sm font-semibold text-[#334c38]">{label}{children}</label>;
}
export function Action({label,run,children,onDone,quiet=false,confirmMessage}:{label:string;run:(data:FormData)=>Promise<unknown>;children?:ReactNode;onDone?:()=>void;quiet?:boolean;confirmMessage?:string}){
 const [saving,setSaving]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(saving||confirmMessage&&!window.confirm(confirmMessage))return;
  const d=new FormData(event.currentTarget);
  setSaving(true);setSaved(false);setError("");
  try{await run(d);setSaved(true);onDone?.()}catch(e){setError(e instanceof Error?e.message:"The server did not save this action.")}finally{setSaving(false)}
 }
 return <form onSubmit={submit} className={children?"grid gap-3":"inline-grid gap-2"}>{children}<button className={quiet?secondary:primary} disabled={saving}>{saving?"Saving…":label}</button>{error&&<Notice error={error}/>}{saved&&<p role="status" className="text-xs font-semibold text-[#28543c]">Saved.</p>}</form>;
}
export function Pager({offset,length,change,limit=30}:{offset:number;length:number;change:(n:number)=>void;limit?:number}){
 if(!offset&&length<limit)return null;
 return <nav aria-label="Results pages" className="mt-4 flex flex-wrap items-center gap-2"><button type="button" className={secondary} disabled={offset===0} onClick={()=>change(offset-limit)}>Previous</button><span className="text-sm">Page {Math.floor(offset/limit)+1}</span><button type="button" className={secondary} disabled={length<limit} onClick={()=>change(offset+limit)}>Next</button></nav>;
}
