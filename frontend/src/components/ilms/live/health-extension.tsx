"use client";

import {useEffect,useState} from "react";
import Link from "next/link";
import {Select} from "@/components/ilms/select";
import type {LiveActor} from "@/lib/ilms-live-client";
import {AccountId,action,Choice,District,formatDate,HForm,History,HPanel,isoDate,NoRows,Note,optional,Pager,Result,titleCase,txt,useRemote,type HistoryEvent,type Page} from "./health-common";

type Assignment={id:string;farmer_id:string;worker_id:string;district:string;created_at:string};
type Support={id:string;farmer_id:string;worker_id?:string|null;district:string;category:string;description:string;case_id?:string|null;status:string;outcome?:string|null;resolved_at?:string|null;created_at:string;history?:HistoryEvent[]};
type Activity={id:string;farmer_id:string;worker_id:string;district:string;support_id?:string|null;case_id?:string|null;kind:string;title:string;note?:string|null;consent_reference?:string|null;due_at?:string|null;status:string;outcome?:string|null;completed_at?:string|null;created_at:string;history?:HistoryEvent[]};
type Resource={id:string;district:string;kind:string;title:string;description:string;source_reference:string;scheduled_at?:string|null;status:string;created_at:string};
const uuid=/^[0-9a-f-]{36}$/i;
const participants=(actor:LiveActor)=>actor.role==="farmer"||actor.role==="crop";

export function ExtensionWorkspace({actor,section}:{actor:LiveActor;section:string}){
 if(section==="field-activity")return <div className="ilms-stack"><FieldActivities actor={actor}/><ExtensionResources actor={actor}/></div>;
 if(section==="extension-resources")return <ExtensionResources actor={actor}/>;
 return <div className="ilms-stack"><Assignments actor={actor}/><SupportPanel actor={actor}/><ExtensionResources actor={actor}/></div>;
}

function Assignments({actor}:{actor:LiveActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0);
 const query=useRemote<Page<Assignment>>("/extension/assignments?limit=25&offset="+offset,version);
 return <HPanel heading={participants(actor)?"Your extension assignment":"Active extension assignments"}>
  {actor.role==="coordinator"&&<HForm label="Save district assignment" onComplete={()=>setVersion(x=>x+1)} onSend={f=>action("/extension/assignments",{
    district:txt(f,"district"),farmer_id:txt(f,"farmer_id"),worker_id:txt(f,"worker_id"),
  })}>
   <District district={actor.district}/><div className="ilms-fields"><AccountId name="farmer_id" label="Farmer account ID"/><AccountId name="worker_id" label="Extension worker account ID"/></div>
  </HForm>}
  <Result query={query}>{data=><>{data.items.length===0&&<NoRows>No active assignments are recorded.</NoRows>}
   <div className="ilms-list">{data.items.map(item=><article className="ilms-entry" key={item.id}>
    <header><h3>{item.district}</h3><span className="ilms-tag">Active</span></header>
    {!participants(actor)&&<p>Farmer account: {item.farmer_id}</p>}{actor.role!=="extension"&&<p>Extension worker account: {item.worker_id}</p>}
    <small>Assigned {formatDate(item.created_at)}</small>
   </article>)}</div><Pager offset={offset} onPage={page} count={data.items.length}/></>}</Result>
 </HPanel>;
}

function SupportPanel({actor}:{actor:LiveActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0),[chosen,choose]=useState<string|null>(null);
 const list=useRemote<Page<Support>>("/extension/requests?limit=25&offset="+offset,version);
 const detail=useRemote<Support>(chosen?"/extension/requests/"+chosen:null,version);
 const refresh=()=>setVersion(x=>x+1);
 useEffect(()=>{
  const open=()=>{const hash=location.hash.replace(/^#(?:request|support)-/,"");if(uuid.test(hash))choose(hash);};
  open();window.addEventListener("hashchange",open);return()=>window.removeEventListener("hashchange",open);
 },[]);
 return <>
 {participants(actor)&&<HPanel heading="Request extension support">
  <HForm clear label="Submit support request" onComplete={refresh} onSend={f=>action("/extension/requests",{
    district:txt(f,"district"),category:txt(f,"category"),description:txt(f,"description"),
  })}>
   <div className="ilms-fields"><District district={actor.district}/><Choice name="category" label="Assistance category" values={["records","livestock","health","market","other"]}/></div>
   <label>How can the extension team help?<textarea name="description" rows={3} minLength={5} maxLength={2000} required/></label>
  </HForm>
 </HPanel>}
 {chosen&&<HPanel heading="Support request details">
  <button type="button" className="ilms-secondary" onClick={()=>choose(null)}>Close details</button>
  <Result query={detail}>{item=><RequestDetail key={item.id} item={item} actor={actor} refresh={refresh}/>}</Result>
 </HPanel>}
 <HPanel heading={participants(actor)?"Your support requests":"Extension support queue"}>
  <Result query={list}>{data=><>{data.items.length===0&&<NoRows>No support requests found.</NoRows>}
   <div className="ilms-list">{data.items.map(item=><article className="ilms-entry" key={item.id} id={"request-"+item.id}>
    <header><h3>{titleCase(item.category)}</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
    <p>{item.description}</p><small>{item.district} · {formatDate(item.created_at)} · Reference {item.id}</small>
    <button type="button" className="ilms-secondary" onClick={()=>choose(item.id)}>View request</button>
   </article>)}</div><Pager offset={offset} onPage={page} count={data.items.length}/></>}</Result>
 </HPanel>
 </>;
}

function RequestDetail({item,actor,refresh}:{item:Support;actor:LiveActor;refresh:()=>void}){
 const owner=participants(actor)&&actor.id===item.farmer_id, worker=actor.role==="extension"&&actor.id===item.worker_id;
 const options=[
  ...(actor.role==="coordinator"&&!["resolved","closed"].includes(item.status)?["assign"]:[]),
  ...(actor.role==="coordinator"&&item.status==="resolved"||owner&&item.status==="resolved"?["close"]:[]),
  ...(owner&&item.status==="awaiting_farmer"?["respond"]:[]),
  ...(worker&&item.status==="assigned"?["start"]:[]),
  ...(worker&&["assigned","in_progress","referred"].includes(item.status)?["request_information"]:[]),
  ...(worker&&["assigned","in_progress"].includes(item.status)?["refer"]:[]),
  ...(worker&&["in_progress","referred"].includes(item.status)?["resolve"]:[]),
 ];
 const [chosen,setChosen]=useState("");
 const data=options.includes(chosen)?chosen:options[0];
 return <div className="ilms-stack">
  <article className="ilms-entry"><header><h3>{titleCase(item.category)} support</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
   <p>{item.description}</p><small>{item.district} · {formatDate(item.created_at)}</small>
   {item.outcome&&<p>Outcome: {item.outcome}</p>}
   {item.case_id&&(actor.role==="farmer"||actor.role==="extension"||actor.role==="supervisor")&&<Link href={"/workspace/health#case-"+item.case_id}>Open linked health case</Link>}
  </article>
  {data&&<HForm label="Save request action" onComplete={refresh} onSend={f=>action("/extension/requests/"+item.id+"/actions",{
    action:txt(f,"action"),note:optional(f,"note"),worker_id:optional(f,"worker_id"),case_id:optional(f,"case_id"),
  })}>
   <Select name="action" label="Request action" value={data} required onValueChange={setChosen} options={options.map(value=>({value,label:titleCase(value)}))}/>
   {data==="assign"&&<AccountId name="worker_id" label="Extension worker account ID"/>}
   {data==="refer"&&<AccountId name="case_id" label="Related active health case ID"/>}
   <Note required={!["assign","start","close"].includes(data)}/>
  </HForm>}
  <HPanel heading="Request history"><History entries={item.history}/></HPanel>
 </div>;
}

function FieldActivities({actor}:{actor:LiveActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0),[chosen,choose]=useState<string|null>(null),[kind,setKind]=useState("visit");
 const list=useRemote<Page<Activity>>("/extension/activities?limit=25&offset="+offset,version);
 const detail=useRemote<Activity>(chosen?"/extension/activities/"+chosen:null,version);
 const assignments=useRemote<Page<Assignment>>(actor.role==="extension"?"/extension/assignments?limit=100":null,version);
 const refresh=()=>setVersion(x=>x+1);
 useEffect(()=>{
  const open=()=>{const hash=location.hash.replace(/^#(?:activity|field)-/,"");if(uuid.test(hash))choose(hash);};
  open();window.addEventListener("hashchange",open);return()=>window.removeEventListener("hashchange",open);
 },[]);
 return <>
 {actor.role==="extension"&&<HPanel heading="Record a field activity" description="Only farmers assigned to you can be selected. Assisted onboarding requires a consent reference; it does not create an account.">
  <Result query={assignments}>{data=>data.items.length===0?<NoRows>No active assignments. Ask the area coordinator to assign the farmer first.</NoRows>:
   <HForm label="Save field activity" onComplete={refresh} clear onSend={f=>{
    const selected=data.items.find(i=>i.id===txt(f,"assignment"));
    if(!selected)throw Error("Select an assigned farmer.");
    return action("/extension/activities",{
      district:selected.district,farmer_id:selected.farmer_id,kind:txt(f,"kind"),title:txt(f,"title"),
      note:optional(f,"note"),consent_reference:optional(f,"consent_reference"),support_id:optional(f,"support_id"),
      case_id:optional(f,"case_id"),due_at:txt(f,"due_at")?isoDate(f,"due_at"):undefined,
    });
   }}>
    <div className="ilms-fields"><Choice name="assignment" label="Farmer assignment" options={data.items.map(i=>({value:i.id,label:i.district+" · "+i.farmer_id}))}/>
    <Select name="kind" label="Field activity type" required value={kind} onValueChange={setKind} options={["visit","observation","follow_up","assisted_onboarding"].map(value=>({value,label:titleCase(value)}))}/>
    <label>Activity title<input name="title" minLength={3} maxLength={180} required/></label>
    {["visit","follow_up"].includes(kind)&&<label>Scheduled time (local)<input name="due_at" type="datetime-local" required/></label>}
    {kind==="assisted_onboarding"&&<label>Farmer consent reference<input name="consent_reference" minLength={3} maxLength={200} required/></label>}
    <AccountId name="support_id" label="Related support request ID (optional)" required={false}/>
    <AccountId name="case_id" label="Related health case ID (optional)" required={false}/></div>
    <Note required={false}/>
   </HForm>}</Result>
 </HPanel>}
 {chosen&&<HPanel heading="Field activity details"><button className="ilms-secondary" type="button" onClick={()=>choose(null)}>Close details</button>
  <Result query={detail}>{item=><div className="ilms-entry"><header><h3>{item.title}</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
   <p>{titleCase(item.kind)} · {item.district}{item.due_at&&" · "+formatDate(item.due_at)}</p>
   {item.note&&<p>{item.note}</p>}{item.outcome&&<p>Outcome: {item.outcome}</p>}
   {item.support_id&&<Link href={"/workspace/support#request-"+item.support_id}>Open support request</Link>}
   {item.status==="pending"&&actor.role==="extension"&&actor.id===item.worker_id&&<HForm label="Record activity outcome" onComplete={refresh} onSend={f=>action("/extension/activities/"+item.id+"/actions",{action:txt(f,"action"),outcome:txt(f,"outcome")})}>
    <Choice name="action" label="Activity decision" values={["complete","cancel"]}/><Note name="outcome" label="Outcome or reason"/>
   </HForm>}<History entries={item.history}/></div>}</Result>
 </HPanel>}
 <HPanel heading="Visits, observations and follow-ups">
  <Result query={list}>{data=><>{data.items.length===0&&<NoRows>No field activities are recorded.</NoRows>}
   <div className="ilms-list">{data.items.map(item=><article className="ilms-entry" key={item.id} id={"activity-"+item.id}><header><h3>{item.title}</h3>
    <span className="ilms-tag">{titleCase(item.status)}</span></header><p>{titleCase(item.kind)} · {item.district} · {formatDate(item.due_at??item.created_at)}</p>
    <button type="button" className="ilms-secondary" onClick={()=>choose(item.id)}>View activity</button>
   </article>)}</div><Pager offset={offset} onPage={page} count={data.items.length}/></>}</Result>
 </HPanel>
 </>;
}

function ExtensionResources({actor}:{actor:LiveActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0),[kind,setKind]=useState("guide");
 const refresh=()=>setVersion(x=>x+1);
 const query=useRemote<Page<Resource>>("/extension/resources?limit=25&offset="+offset,version);
 return <HPanel heading="Extension resources and workshops" description="Only approved resources are visible to farmers.">
  {["extension","coordinator"].includes(actor.role)&&<details className="ilms-entry"><summary>Suggest an official resource</summary>
   <HForm label="Submit resource for review" clear onComplete={refresh} onSend={f=>action("/extension/resources",{
    district:txt(f,"district"),kind:txt(f,"kind"),title:txt(f,"title"),description:txt(f,"description"),source_reference:txt(f,"source"),
    scheduled_at:txt(f,"scheduled_at")?isoDate(f,"scheduled_at"):undefined,
   })}>
    <div className="ilms-fields"><District district={actor.district}/>
     <Select name="kind" label="Resource type" value={kind} onValueChange={setKind} required options={[{value:"guide",label:"Guide"},{value:"workshop",label:"Workshop"}]}/>
     <label>Resource title<input name="title" minLength={3} maxLength={180} required/></label>
     <label>Official source reference<input name="source" minLength={3} maxLength={500} required/></label>
     {kind==="workshop"&&<label>Workshop time (local)<input name="scheduled_at" type="datetime-local" required/></label>}
    </div>
    <label>Resource description<textarea name="description" minLength={5} maxLength={2000} required rows={3}/></label>
   </HForm>
  </details>}
  <Result query={query}>{data=><>{data.items.length===0&&<NoRows>No extension resources are available.</NoRows>}
   <div className="ilms-list">{data.items.map(item=><article className="ilms-entry" key={item.id}><header><h3>{item.title}</h3><span className="ilms-tag">{titleCase(item.status)}</span></header>
    <p>{item.description}</p><small>{titleCase(item.kind)} · {item.district}{item.scheduled_at&&" · "+formatDate(item.scheduled_at)}</small>
    <p>Official source: {item.source_reference}</p>
    {["coordinator","supervisor"].includes(actor.role)&&["pending","approved"].includes(item.status)&&<HForm label="Save resource decision" onComplete={refresh} onSend={f=>action("/extension/resources/"+item.id+"/review",{decision:txt(f,"decision"),reason:txt(f,"reason")})}>
     <Choice name="decision" label="Approval decision" values={item.status==="pending"?["approved"]:["withdrawn"]}/><Note name="reason" label="Independent review note" max={1000}/>
    </HForm>}
   </article>)}</div><Pager offset={offset} onPage={page} count={data.items.length}/></>}</Result>
 </HPanel>;
}
