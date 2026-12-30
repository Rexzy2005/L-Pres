"use client";

import {useEffect,useState} from "react";
import {live} from "@/lib/ilms-live-client";
import type { DomainActor } from "@/lib/ilms-roles";
import {action,Choice,District,errorText,formatDate,HForm,HPanel,isoDate,NoRows,Note,optional,Pager,Result,titleCase,txt,useRemote,type Page} from "./health-common";

type Species={code:string;label:string};
type Advisory={
 id:string; title:string; source_name:string; source_reference:string; district:string; locality?:string|null;
 audience:string; species:string[]; severity:string; guidance:string; status:string; expires_at:string;
 supersedes_id?:string|null; published_at?:string|null; change_reason?:string|null;
 in_app?:{available_at:string;viewed_at?:string|null;acknowledged_at?:string|null;eligibility_basis:string};
};
type Delivery={in_app:{available:number;viewed:number;acknowledged:number};external:{channel:string;status:string;total:number}[]};
const uuid=/^[0-9a-f-]{36}$/i;

function advisoryForm(form:FormData){
 return {
   title:txt(form,"title"),source_name:txt(form,"source_name"),source_reference:txt(form,"source_reference"),
   district:txt(form,"district"),locality:optional(form,"locality"),species:form.getAll("species").map(String),
   audience:txt(form,"audience"),severity:txt(form,"severity"),guidance:txt(form,"guidance"),
   expires_at:isoDate(form,"expires_at"),
 };
}
function AdvisoryFields({species,district,original}:{species:Species[];district?:string|null;original?:Advisory}){
 return <>
  <div className="ilms-fields">
   <label>Title<input name="title" minLength={5} maxLength={180} defaultValue={original?.title} required/></label>
   <label>Official source name<input name="source_name" minLength={3} maxLength={200} defaultValue={original?.source_name} required/></label>
   <label>Source reference or official URL<input name="source_reference" minLength={3} maxLength={500} defaultValue={original?.source_reference} required/></label>
   {original?<label>Local government area<input value={original.district} readOnly/><input type="hidden" name="district" value={original.district}/></label>:<District district={district}/>}
   <label>Community (optional)<input name="locality" maxLength={120} minLength={2} defaultValue={original?.locality??""}/></label>
   <Choice name="audience" label="Audience" values={["livestock_farmers","all_farmers"]} defaultValue={original?.audience??"livestock_farmers"}/>
   <Choice name="severity" label="Advisory priority" values={["notice","urgent","critical"]} defaultValue={original?.severity??"notice"}/>
   <label>Expires (local time)<input type="datetime-local" name="expires_at" required/></label>
  </div>
  <fieldset><legend>Target species</legend><p className="ilms-muted">Leave all unchecked for a notice with no species restriction.</p>
   <div className="ilms-fields">{species.map(item=><label className="flex items-center gap-2" key={item.code}>
    <input type="checkbox" name="species" value={item.code} defaultChecked={original?.species.includes(item.code)} style={{width:"auto",minHeight:"auto"}}/>{item.label}
   </label>)}</div>
  </fieldset>
  <label>Precautions and official guidance<textarea name="guidance" rows={4} minLength={5} maxLength={3000} defaultValue={original?.guidance} required/></label>
 </>;
}

export function AdvisoryWorkspace({actor}:{actor:DomainActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0),[selected,select]=useState<string|null>(null);
 const [history,setHistory]=useState(false),[openError,setOpenError]=useState(""),[opening,setOpening]=useState(false);
 const staff=actor.role==="health"||actor.role==="supervisor";
 const advisories=useRemote<Page<Advisory>>("/advisories?offset="+offset+"&limit=25&include_history="+history,version);
 const species=useRemote<Species[]>(actor.role==="health"?"/species":null);
 const detail=useRemote<Advisory>(selected?"/advisories/"+selected:null,version);
 const delivery=useRemote<Delivery>(staff&&selected?"/advisories/"+selected+"/delivery":null,version);
 const refresh=()=>setVersion(x=>x+1);
 useEffect(()=>{
  const open=()=>{const hash=location.hash.replace(/^#(?:notice|advisory)-/,"");if(uuid.test(hash))select(hash);};
  open();window.addEventListener("hashchange",open);return()=>window.removeEventListener("hashchange",open);
 },[]);
 async function open(item:Advisory){
  if(opening)return;
  setOpenError("");setOpening(true);
  try{if(!staff&&!item.in_app?.viewed_at)await action("/advisories/"+item.id+"/viewed");select(item.id);refresh();}
  catch(error){setOpenError(errorText(error));}finally{setOpening(false);}
 }
 return <div className="ilms-stack">
  {actor.role==="health"&&<HPanel heading="Draft an official advisory" description="Use an attributable official source. A supervisor must review and approve the draft before anyone receives it.">
   <Result query={species}>{choices=><HForm label="Save draft" clear onComplete={refresh} onSend={f=>action("/advisories",advisoryForm(f))}>
    <AdvisoryFields species={choices} district={actor.lga}/>
   </HForm>}</Result>
  </HPanel>}
  {selected&&<HPanel heading="Advisory details">
    <button type="button" className="ilms-secondary" onClick={()=>select(null)}>Close details</button>
    <Result query={detail}>{item=><div className="ilms-stack">
     <article className="ilms-entry"><header><h3>{item.title}</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
      <p>{item.guidance}</p><dl><dt><strong>Official source</strong></dt><dd>{item.source_name} · {item.source_reference}</dd>
      <dt><strong>Audience and area</strong></dt><dd>{titleCase(item.audience)} · {item.district}{item.locality&&" · "+item.locality} · {item.species.length?item.species.map(titleCase).join(", "):"All species"}</dd>
      <dt><strong>Published / expiry</strong></dt><dd>{formatDate(item.published_at)??"Not published"} / {formatDate(item.expires_at)}</dd></dl>
      {item.change_reason&&<p>Update: {item.change_reason}</p>}{item.in_app?.acknowledged_at&&<small>Acknowledged {formatDate(item.in_app.acknowledged_at)}</small>}
     </article>
     {!staff&&!item.in_app?.viewed_at&&<HForm label="Mark advisory as viewed" onComplete={refresh} onSend={()=>action("/advisories/"+item.id+"/viewed")}/>}
     {!staff&&item.status==="published"&&!item.in_app?.acknowledged_at&&<HForm label="Acknowledge advisory" onComplete={refresh} onSend={()=>action("/advisories/"+item.id+"/acknowledge")}/>}
     {actor.role==="supervisor"&&item.status==="draft"&&<HForm label="Approve verified source" onComplete={refresh} onSend={f=>action("/advisories/"+item.id+"/approve",{reason:txt(f,"reason")})}>
      <Note name="reason" label="Independent approval evidence" max={1000}/>
     </HForm>}
     {actor.role==="supervisor"&&item.status==="approved"&&<HForm label="Publish approved advisory" onComplete={refresh} onSend={()=>action("/advisories/"+item.id+"/publish")}/>}
     {actor.role==="supervisor"&&item.status==="published"&&<details className="ilms-entry"><summary>Withdraw advisory</summary>
      <HForm label="Withdraw advisory" onComplete={refresh} onSend={f=>action("/advisories/"+item.id+"/withdraw",{reason:txt(f,"reason")})}><Note name="reason" label="Withdrawal reason" max={1000}/></HForm>
     </details>}
     {actor.role==="health"&&item.status==="published"&&<details className="ilms-entry"><summary>Draft a correction</summary>
      <Result query={species}>{choices=><HForm label="Submit correction for approval" onComplete={refresh} onSend={f=>action("/advisories/"+item.id+"/correct",{...advisoryForm(f),reason:txt(f,"reason")})}>
       <AdvisoryFields species={choices} original={item}/><Note name="reason" label="Correction rationale" max={1000}/>
      </HForm>}</Result>
     </details>}
    </div>}</Result>
    {staff&&<Result query={delivery}>{stats=><div className="ilms-entry"><h3>Actual delivery state</h3>
      <p>{stats.in_app.available} in-app entries · {stats.in_app.viewed} viewed · {stats.in_app.acknowledged} acknowledged</p>
      {stats.external.length===0?<p>No external delivery status recorded. In-app availability is not proof of SMS or push delivery.</p>:
       <ul>{stats.external.map(row=><li key={row.channel+row.status}>{titleCase(row.channel)} · {titleCase(row.status)}: {row.total}</li>)}</ul>}
    </div>}</Result>}
  </HPanel>}
  <HPanel heading="Local advisories" description="Official outbreak information is separate from individual illness reports.">
   {!staff&&<button type="button" className="ilms-secondary" aria-pressed={history} onClick={()=>{page(0);setHistory(x=>!x);}}>{history?"Show current advisories":"Include advisory history"}</button>}
   {openError&&<p role="alert" className="ilms-warn">{openError}</p>}
   <Result query={advisories}>{response=><>{response.items.length===0&&<NoRows>No advisories are available.</NoRows>}
    <div className="ilms-list">{response.items.map(item=><article className="ilms-entry" key={item.id} id={"advisory-"+item.id}><header><h3>{item.title}</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
    <p>{titleCase(item.severity)} · {item.district}{item.locality&&" · "+item.locality}</p>
    <small>{item.source_name} · {formatDate(item.published_at??item.expires_at)}</small>
    <button type="button" className="ilms-secondary" disabled={opening} onClick={()=>void open(item)}>View advisory</button>
    </article>)}</div><Pager offset={offset} onPage={page} count={response.items.length}/></>}</Result>
  </HPanel>
 </div>;
}
