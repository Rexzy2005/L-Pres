"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Select } from "@/components/ilms/select";
import { useFarmChoices, type Animal, type Farm } from "./farm-shared";
import { formatDate, titleCase, useRemote, type Page } from "./health-common";

const pageSize = 25;
type Named = { id: string; name: string; district: string };
export type Assignment = {id:string; farmer_id:string; worker_id:string; farmer_name:string; worker_name:string; district:string; created_at:string};
type Choices<T> = Page<T> & {has_more?:boolean};
type Props<T> = {
  path: string; name: string; label: string; describe: (row:T)=>string;
  search?: string; required?: boolean; empty?: ReactNode; change?: (row?:T)=>void;
};

// Search and pagination only touch the signed-in user's scoped endpoints. Stale pages
// must never leave a valid hidden selection when the district or search changes.
function Lookup<T extends {id:string}>({path,name,label,describe,search,required=true,empty,change}:Props<T>){
  const [text,setText]=useState("");
  const [epoch,setEpoch]=useState(0);
  const [filter,setFilter]=useState("");
  const [offset,setOffset]=useState(0);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const form=root.current?.closest("form");
    const reset=()=>{setText("");setFilter("");setOffset(0);};
    form?.addEventListener("reset",reset);
    return ()=>form?.removeEventListener("reset",reset);
  },[]);
  useEffect(()=>{
    if(filter===text.trim())return;
    const id=setTimeout(()=>setFilter(text.trim()),250);
    return ()=>clearTimeout(id);
  },[text,filter]);
  const params=new URLSearchParams({limit:String(pageSize),offset:String(offset)});
  if(filter)params.set("search",filter);
  const pending=text.trim()!==filter;
  const url=path+(path.includes("?")?"&":"?")+params;
  const query=useRemote<Choices<T>|T[]>(pending?null:url);
  const rows=Array.isArray(query.data)?query.data:query.data?.items??[];
  const more=(!Array.isArray(query.data)?query.data?.has_more:undefined)??rows.length===pageSize;
  const options=rows.map(row=>({value:row.id,label:describe(row)}));
  if(!required)options.unshift({value:"",label:"None"});
  function move(next:number){change?.();setOffset(next);}
  return <div className="grid min-w-0 content-start gap-2" ref={root}>
    {search&&<label>{search}<input type="search" value={text} maxLength={100} autoComplete="off"
      onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}
      onChange={e=>{move(0);setEpoch(n=>n+1);setText(e.currentTarget.value);}}/></label>}
    <Select key={url+":"+epoch} name={name} label={label} options={options} required={required}
      placeholder={pending||query.loading?"Loading choices…":"Choose "+label.toLowerCase()}
      onValueChange={id=>change?.(rows.find(item=>item.id===id))}/>
    {query.error?<div role="alert" className="ilms-warn">{query.error} <button className="ilms-secondary" type="button" onClick={query.retry}>Try again</button></div>
      :query.data&&rows.length===0&&<p className="ilms-muted" role="status">{filter||offset?"No matches on this page.":empty??"No eligible options in this area."}</p>}
    {(offset>0||more)&&<div className="ilms-actions" aria-label={label+" pages"}>
      <button className="ilms-secondary" type="button" onClick={()=>move(offset-pageSize)} disabled={!offset}>Previous</button>
      <small aria-live="polite">Page {offset/pageSize+1}</small>
      <button className="ilms-secondary" type="button" onClick={()=>move(offset+pageSize)} disabled={!more||offset>=20000}>Next</button>
    </div>}
  </div>;
}

export function Participant({kind,district,name,label,required=true}:{kind:"farmer"|"extension"|"health"|"vet";district:string;name:string;label:string;required?:boolean}){
  const path="/extension/participants?"+new URLSearchParams({kind,district});
  return <Lookup<Named> key={path} {...{name,label,path,required}} search={"Find "+label.toLowerCase()+" by name"}
    describe={row=>row.name+" · "+row.district+" · "+row.id.slice(-6)}/>;
}

export function IllnessAnimal(){
  const [version,retry]=useState(0);
  const farms=useFarmChoices<Farm>("/farms",version);
  const names=new Map(farms.data?.map(f=>[f.id,f.name] as const));
  return <>
    {farms.error&&<p className="ilms-warn" role="alert">Farm names could not be loaded. <button type="button" className="ilms-secondary" onClick={()=>retry(x=>x+1)}>Retry farm names</button></p>}
    <Lookup<Animal> path="/animals?status=active" name="animal_id" label="Animal or group" search="Find by animal name or tag"
      empty={<>No active livestock are registered. <Link href="/workspace/livestock#register">Register livestock</Link>.</>}
      describe={a=>[a.name,titleCase(a.species),a.kind==="group"?"Group":"",names.get(a.farm_id),a.id.slice(-6)].filter(Boolean).join(" · ")}/>
  </>;
}

export function AssignmentChoice({change}:{change:(row?:Assignment)=>void}){
  return <Lookup<Assignment> path="/extension/assignments" name="assignment" label="Farmer assignment" search="Find an assigned farmer by name"
    change={change} empty="No active assignments. Ask the area coordinator to assign the farmer first."
    describe={row=>row.farmer_name+" · "+row.district+" · "+row.farmer_id.slice(-6)}/>;
}

type Related = {id:string;symptoms?:string;category?:string;created_at:string;status:string};
export function RelatedChoice({farmer_id,district,health,required=false}:{farmer_id:string;district:string;health:boolean;required?:boolean}){
  const path=(health?"/health/cases?":"/extension/requests?")+new URLSearchParams({farmer_id,district});
  const label=(health?"Related health case":"Related support request")+(required?"":" (optional)");
  return <Lookup<Related> key={path} path={path} name={health?"case_id":"support_id"} label={label} required={required}
    describe={r=>[(r.symptoms||titleCase(r.category||"Request")).slice(0,55),titleCase(r.status),formatDate(r.created_at)].join(" · ")}
    empty="No matching records within your access."/>;
}

export function ReferralChoice({farmer_id,district}:{farmer_id:string;district:string}){
  const [manual,setManual]=useState(false);
  return <div className="grid gap-2">
    {manual?<label>Case reference provided by the farmer<input required name="case_id" autoComplete="off" spellCheck={false} pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"/></label>
      :<RelatedChoice farmer_id={farmer_id} district={district} health required/>}
    <button type="button" className="ilms-secondary" onClick={()=>setManual(!manual)}>{manual?"Choose an assigned case":"Use a farmer-provided reference"}</button>
    <small>Referrals require an open case. Linking a reference does not grant access to clinical records.</small>
  </div>;
}
