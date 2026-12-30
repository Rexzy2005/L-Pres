"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Select } from "@/components/ilms/select";
import { live } from "@/lib/ilms-live-client";

export type Page<T> = {items: T[]; offset?: number; limit?: number};
export type HistoryEvent = {id:string; action:string; actor_id?:string; note?:string|null; created_at:string};
export const LGAS = ["Barkin Ladi","Bassa","Bokkos","Jos East","Jos North","Jos South","Kanam","Kanke","Langtang North","Langtang South","Mangu","Mikang","Pankshin","Qua'an Pan","Riyom","Shendam","Wase"];
export const txt = (data:FormData, name:string) => String(data.get(name) ?? "").trim();
export const optional = (data:FormData, name:string) => txt(data,name) || undefined;
export const titleCase = (s:string) => s.replace(/_/g," ").replace(/^[a-z]/,x=>x.toUpperCase());
export function formatDate(value?:string|null){
  if(!value)return null;
  const date=new Date(value);
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(date):null;
}
export function isoDate(data:FormData,name:string){
  const raw=txt(data,name), value=new Date(raw);
  if(!raw||!Number.isFinite(value.getTime()))throw Error("Enter a valid date and time.");
  return value.toISOString();
}
export const errorText=(error:unknown)=>error instanceof Error?error.message:"The server could not complete this request.";
export const action=(path:string,data?:unknown,method:"POST"|"PUT"="POST")=>live(path,{method,data});
// Resolve a detail independently of the paged list. Keep refresh and copied links useful.
export function useLinkedRecord(prefix:string,alias?:string){
  const [selected,setSelected]=useState<string|null>(null);
  useEffect(()=>{
    const open=()=>{
      const match=/^#([a-z]+)-([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.exec(location.hash);
      setSelected(match&&(match[1]===prefix||match[1]===alias)?match[2]:null);
    };
    open();window.addEventListener("hashchange",open);
    return ()=>window.removeEventListener("hashchange",open);
  },[prefix,alias]);
  function choose(id:string|null){
    const hash=id?"#"+prefix+"-"+id:"";
    window.history.replaceState(window.history.state,"",location.pathname+location.search+hash);
    setSelected(id);
  }
  return [selected,choose] as const;
}

export function useRemote<T>(path:string|null, version=0){
  const [item,setItem]=useState<{key:string; data:T|null; error:string}>({key:"",data:null,error:""});
  const [retry,setRetry]=useState(0);
  const key=path===null?"":path+"::"+version+"::"+retry;
  useEffect(()=>{
    if(!path)return;
    let active=true;
    void live<T>(path).then(data=>{if(active)setItem({key,data,error:""});}).catch((error:unknown)=>{
      if(active)setItem({key,data:null,error:errorText(error)});
    });
    return()=>{active=false;};
  },[path,key]);
  return {data:item.key===key?item.data:null,error:item.key===key?item.error:"",loading:!!path&&item.key!==key,
    retry:()=>setRetry(x=>x+1)};
}
export type Remote<T> = ReturnType<typeof useRemote<T>>;
export function Result<T>({query,children,disabled=false}:{query:Remote<T>;children:(data:T)=>ReactNode;disabled?:boolean}){
  if(disabled)return null;
  if(query.loading)return <p role="status" className="ilms-empty">Loading from L-PRES…</p>;
  if(query.error)return <div className="ilms-warn" role="alert"><p>{query.error}</p><button type="button" className="ilms-secondary mt-3" onClick={query.retry}>Try again</button></div>;
  if(query.data===null)return null;
  return <>{children(query.data)}</>;
}
export function HPanel({heading,description,children,anchor}:{heading:string;description?:string;children:ReactNode;anchor?:string}){
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!anchor)return;
    const focus=()=>{
      if(location.hash!=="#"+anchor)return;
      panel.current?.focus({preventScroll:true});
      panel.current?.scrollIntoView({block:"start"});
    };
    const frame=requestAnimationFrame(focus);
    window.addEventListener("hashchange",focus);
    return ()=>{cancelAnimationFrame(frame);window.removeEventListener("hashchange",focus);};
  },[anchor]);
  return <section ref={panel} className="ilms-card" id={anchor} tabIndex={anchor?-1:undefined}><header className="ilms-cardhead"><h2>{heading}</h2>{description&&<p>{description}</p>}</header>{children}</section>;
}
export const NoRows=({children}:{children:ReactNode})=><p className="ilms-empty">{children}</p>;
export function Choice({name,label,values,options,defaultValue,required=true}:{name:string;label:string;values?:readonly string[];options?:{value:string;label:string}[];defaultValue?:string;required?:boolean}){
 return <Select name={name} label={label} required={required} defaultValue={defaultValue} placeholder={"Select "+label.toLowerCase()} options={options??(values??[]).map(value=>({value,label:titleCase(value)}))}/>;
}
export function District({district,permission,change}:{district?:string|null;permission?:"review-health"|"manage-extension";change?:(district:string)=>void}){
  const scope=useRemote<{permissions:Record<string,string[]>}>(permission?"/institutional/scope":null);
  const districts=permission?scope.data?.permissions[permission]??[]:LGAS;
  return <>
    <Select name="district" label="Local government area" required options={districts.map(value=>({value,label:value}))}
      value={change?district??"":undefined} defaultValue={district??undefined} onValueChange={change}/>
    {scope.error&&<p role="alert" className="ilms-warn">{scope.error} <button type="button" className="ilms-secondary" onClick={scope.retry}>Retry areas</button></p>}
  </>;
}
export const Note=({name="note",label="Notes",required=true,max=1600}:{name?:string;label?:string;required?:boolean;max?:number})=>
  <label>{label}<textarea name={name} required={required} minLength={3} maxLength={max} rows={3}/></label>;
export function HForm({onSend,label,children,onComplete,clear=false}:{onSend:(data:FormData,key:string)=>Promise<unknown>;label:string;children?:ReactNode;onComplete?:()=>void;clear?:boolean}){
 const lock=useRef(false), attempt=useRef({key:"",input:""});
 const [busy,setBusy]=useState(false), [error,setError]=useState(""), [saved,setSaved]=useState(false);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(lock.current)return;
  lock.current=true;setBusy(true);setError("");setSaved(false);
  const form=event.currentTarget;
  try{
    const data=new FormData(form);
    const input=JSON.stringify(Array.from(data.entries()));
    if(!attempt.current.key||attempt.current.input!==input)attempt.current={key:crypto.randomUUID(),input};
    await onSend(data,attempt.current.key);
    attempt.current={key:"",input:""};
    if(clear)form.reset();setSaved(true);onComplete?.();
  }
  catch(err){setError(errorText(err));}
  finally{lock.current=false;setBusy(false);}
 }
 return <form className="ilms-form" onSubmit={submit} aria-busy={busy} onChange={()=>setSaved(false)}><fieldset className="grid min-w-0 gap-3" disabled={busy}>{children}</fieldset>
  {error&&<p role="alert" className="ilms-warn">{error}</p>}
  {saved&&<p role="status" className="ilms-muted">Saved to L-PRES.</p>}
  <div><button type="submit" className="ilms-primary" disabled={busy}>{busy?"Saving…":label}</button></div>
 </form>;
}
export function Pager({offset,onPage,size=25,count}:{offset:number;onPage:(offset:number)=>void;size?:number;count:number}){
 if(offset===0&&count<size)return null;
 return <nav className="ilms-actions" aria-label="Results pagination"><button type="button" className="ilms-secondary" disabled={offset===0} onClick={()=>onPage(Math.max(0,offset-size))}>Previous page</button>
 <span>Page {Math.floor(offset/size)+1}</span>
 <button type="button" className="ilms-secondary" disabled={count<size||offset+size>20_000} onClick={()=>onPage(offset+size)}>Next page</button></nav>;
}
export function History({entries}:{entries?:HistoryEvent[]}){
 if(!entries?.length)return <NoRows>No case activity recorded.</NoRows>;
 return <ol className="space-y-2">{entries.map(entry=><li key={entry.id}><strong>{titleCase(entry.action)}</strong>{entry.note&&<p>{entry.note}</p>}<small>{formatDate(entry.created_at)}</small></li>)}</ol>;
}
