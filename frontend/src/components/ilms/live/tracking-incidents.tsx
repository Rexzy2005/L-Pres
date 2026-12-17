"use client";

import { useEffect,useRef,useState,type FormEvent } from "react";
import { AlertTriangle,ChevronRight,ClipboardList } from "lucide-react";
import { live } from "@/lib/ilms-live-client";
import { Select } from "@/components/ilms/select";
import { ScopedFiles } from "@/components/ilms/live/comms-files";
import { action,card,Empty,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { type Animal,type BeforePage,type Farm,type Incident,type IncidentDetail,type Note,actions,endpoint,errorText,farmPath,stamp,statuses } from "./tracking-types";

const unresolved=new Set(["reported","under_review","follow_up","closed_unresolved","confirmed_theft"]);
const caseOptions=(status:string, officer:boolean)=>{
 const values=["note"];
 if(["reported","under_review","follow_up"].includes(status))values.push("withdraw");
 if(unresolved.has(status))values.push("recover");
 if(["closed_unresolved","withdrawn"].includes(status))values.push("reopen");
 if(officer){
  if(["reported","follow_up"].includes(status))values.push("review");
  if(status==="under_review")values.push("follow_up");
  if(["under_review","follow_up"].includes(status))values.push("close_unresolved","confirm_theft");
  if(["under_review","follow_up","confirmed_theft"].includes(status))values.push("confirm_loss");
 }
 return values;
};

export function IncidentsLive({farm,animals,farmer,deepLink}:{farm:Farm;animals:Animal[];farmer:boolean;deepLink?:string}){
 const [cases,setCases]=useState<Incident[]>([]);
 const [before,setBefore]=useState<string|null>(null);
 const [selected,setSelected]=useState(deepLink??"");
 const [show,setShow]=useState(false);
 const [all,setAll]=useState(false);
 const [status,setStatus]=useState("");
 const [error,setError]=useState("");
 const [selectedAnimal,setSelectedAnimal]=useState("");
 const [busy,setBusy]=useState(false);
 const [loading,setLoading]=useState(true);
 const [version,setVersion]=useState(0);
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false}},[]);
 useEffect(()=>{
  let current=true;
  setLoading(true);
  void live<BeforePage<Incident,string>>(farmPath(farm.id,"/incidents?limit=50")).then(r=>{if(current){setCases(r.items);setBefore(r.next_before);}}).catch(e=>{if(current)setError(errorText(e));}).finally(()=>{if(current)setLoading(false)});
  return()=>{current=false}
 },[farm.id,version]);
 const names=new Map(animals.map(a=>[a.id,a.name]));
 const eligible=animals.filter(a=>a.status==="active"&&(a.kind==="individual"||a.unidentified_count>0)&&!cases.some(i=>i.animal_id===a.id&&unresolved.has(i.status)));
 const chosen=eligible.find(x=>x.id===selectedAnimal);
 const max=chosen?.kind==="group"?chosen.unidentified_count:1;
 function create(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(busy||!chosen)return;
  const d=new FormData(e.currentTarget),observed=String(d.get("observed_at"));
  setBusy(true);setError("");setStatus("");
  void live<Incident>(endpoint("/incidents"),{method:"POST",data:{animal_id:chosen.id,kind:d.get("kind"),quantity:Number(d.get("quantity")),observed_at:observed+(observed.length===16?":00":"")+"+01:00",note:d.get("note")}}).then(item=>{
   if(active.current){setCases(old=>[item,...old]);setSelected(item.id);setShow(false);setSelectedAnimal("");setStatus("Report filed.");}
  }).catch(e=>{if(active.current)setError(errorText(e));}).finally(()=>{if(active.current)setBusy(false);});
 }
 async function more(){
  if(!before||busy)return;
  setBusy(true);
  try{const r=await live<BeforePage<Incident,string>>(farmPath(farm.id,"/incidents?limit=50&before="+encodeURIComponent(before)));if(active.current){setCases(c=>[...c,...r.items.filter(x=>!c.some(old=>old.id===x.id))]);setBefore(r.next_before);}}
  catch(e){if(active.current)setError(errorText(e))}
  finally{if(active.current)setBusy(false)}
 }
 return <div className="grid min-w-0 gap-4">
  <section className={card}>
   <Header title="Livestock incidents" detail={farmer?"Report missing livestock without changing ownership records. Keep the report current as the situation changes.":"Review cases assigned to you for this farm."}/>
   <div className="mb-3 flex flex-wrap gap-2">
    {farmer&&<button type="button" aria-expanded={show} className={action} onClick={()=>setShow(s=>!s)}><AlertTriangle size={17}/> {show?"Close report form":"Report missing livestock"}</button>}
    <button type="button" className={secondary} aria-pressed={all} onClick={()=>setAll(!all)}>{all?"Show unresolved":"Show all cases"}</button>
   </div>
   {show&&(eligible.length?<form onSubmit={create} className={grid+" mb-4 rounded-xl bg-[#f1f6f1] p-4"}>
    <Select required label="Animal or livestock group" options={eligible.map(a=>({value:a.id,label:a.name+(a.kind==="group"?" · group":"")}))} value={selectedAnimal} onValueChange={setSelectedAnimal}/>
    <Select required label="Report type" name="kind" defaultValue="missing" options={[{value:"missing",label:"Missing livestock"},{value:"suspected_theft",label:"Suspected theft"}]}/>
    <Field label="Number affected"><input key={selectedAnimal} name="quantity" className={field} type="number" min={1} max={max} defaultValue={1} required/></Field>
    <Field label="When last noticed (WAT)"><input type="datetime-local" name="observed_at" className={field} required/></Field>
    <div className="sm:col-span-2"><Field label="What happened?"><textarea name="note" rows={3} className={field} required maxLength={1200} placeholder="Add relevant information, without private coordinates or unrelated personal details." /></Field></div>
    <div className="sm:col-span-2"><button type="submit" className={action} disabled={busy||!chosen}>File incident report</button></div>
   </form>:<div className="mb-4"><Empty>There is no eligible registered livestock on this farm to report.</Empty></div>)}
   <Failure text={error}/>{status&&<p role="status" className="mb-2 text-sm text-[#245c40]">{status}</p>}
   {loading&&<p role="status">Loading incident reports…</p>}
   {!loading&&!cases.some(i=>all||unresolved.has(i.status))&&<Empty>{all?"No incidents have been reported on this farm.":"There are no unresolved incidents on this farm."}</Empty>}
   <ol className="grid gap-2">{cases.filter(i=>all||unresolved.has(i.status)).map(i=><li key={i.id}>
    <button type="button" aria-pressed={selected===i.id} onClick={()=>setSelected(i.id)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-lg border border-[#d8e5db] p-3 text-left aria-pressed:bg-[#e8f2e9]">
     <span className="min-w-0"><strong className="block break-words text-sm">{names.get(i.animal_id)??(i.kind==="suspected_theft"?"Suspected theft":"Missing livestock")}</strong><span className="block text-xs leading-5 text-[#4e655a]">{statuses[i.status]??i.status} · {stamp(i.observed_at)}</span></span><ChevronRight size={18} className="shrink-0"/>
    </button>
   </li>)}</ol>
   {before&&<button type="button" className={secondary+" mt-3"} disabled={busy} onClick={()=>void more()}>Load older incidents</button>}
  </section>
  {selected&&<CaseDetail key={selected} incidentId={selected} names={names} farmer={farmer} onClose={()=>setSelected("")} onChanged={i=>{setCases(old=>old.map(x=>x.id===i.id?i:x));setVersion(v=>v+1);}}/>}
 </div>
}

function CaseDetail({incidentId,names,farmer,onClose,onChanged}:{incidentId:string;names:Map<string,string>;farmer:boolean;onClose:()=>void;onChanged:(i:Incident)=>void}){
 const [data,setData]=useState<IncidentDetail>();
 const [notes,setNotes]=useState<Note[]>([]);
 const [next,setNext]=useState<number|null>(null);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [selectedAction,setSelectedAction]=useState("note");
 const [busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const alive=useRef(true);
 useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
 const path=endpoint("/incidents/"+encodeURIComponent(incidentId));
 useEffect(()=>{
  let current=true;
  void live<IncidentDetail>(path).then(r=>{if(current){setData(r);setNotes(r.timeline);setNext(r.next_after);}}).catch(e=>{if(current){setData(undefined);setError(errorText(e));}});
  return()=>{current=false};
 },[path,revision]);
 async function more(){
  if(next===null||busy)return;
  setBusy(true);
  try{const r=await live<IncidentDetail>(path+"?limit=50&after="+next);if(alive.current){setNotes(old=>[...old,...r.timeline]);setNext(r.next_after);}}
  catch(e){if(alive.current)setError(errorText(e))}
  finally{if(alive.current)setBusy(false)}
 }
 async function update(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(busy)return;
  const element=e.currentTarget,f=new FormData(element);
  if(selectedAction==="confirm_loss"&&!f.has("confirmed"))return setError("Confirm the inventory adjustment before submitting.");
  setBusy(true);setError("");setNotice("");
  try{const r=await live<Incident>(path,{method:"PATCH",data:{action:selectedAction,note:f.get("note")}});if(alive.current){onChanged(r);setRevision(n=>n+1);setNotice("Case updated.");setSelectedAction("note");element.reset();}}
  catch(e){if(alive.current)setError(errorText(e))}
  finally{if(alive.current)setBusy(false)}
 }
 return <section className={card}><div className="flex flex-wrap items-start justify-between gap-2"><Header title={data?(names.get(data.animal_id)??"Livestock incident"):"Incident details"} detail={data?statuses[data.status]+" · Reported "+stamp(data.reported_at):undefined}/><button type="button" className={secondary} onClick={onClose}>Close details</button></div>
  <Failure text={error}/>{notice&&<p role="status" className="mb-2 text-sm text-[#245c40]">{notice}</p>}
  {!data&&!error&&<p role="status">Loading history…</p>}
  {data&&<>
   <p className="mb-3 text-sm text-[#426155]">{data.kind==="suspected_theft"?"Suspected theft":"Missing livestock"} · {data.quantity} affected · Observed {stamp(data.observed_at)}</p>
   <h3 className="mb-2 flex items-center gap-2 font-semibold"><ClipboardList size={17}/> Case history</h3>
   <ol className="mb-3 grid gap-2">{notes.map(n=><li key={n.id} className="rounded-lg bg-[#f0f5f1] p-3 text-sm"><p className="font-semibold">{n.action==="reported"?"Initial report":actions[n.action]??n.action} · {stamp(n.at)}</p>{n.note&&<p className="mt-1 whitespace-pre-wrap break-words">{n.note}</p>}</li>)}</ol>
   {next!==null&&<button type="button" className={secondary+" mb-3"} onClick={()=>void more()} disabled={busy}>Load more case history</button>}
   <form onSubmit={update} className="mb-4 grid gap-3 rounded-xl bg-[#f1f6f1] p-4">
    <Select label="Case action" value={selectedAction} onValueChange={setSelectedAction} options={caseOptions(data.status,!farmer).map(value=>({value,label:actions[value]}))}/>
    <Field label="Case note"><textarea className={field} name="note" rows={3} required maxLength={1200}/></Field>
    {selectedAction==="confirm_loss"&&<label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirmed" required/> This decision permanently adjusts the recorded inventory. Only confirm a substantiated loss.</label>}
    <div><button type="submit" className={action} disabled={busy}>Save case update</button></div>
   </form>
   <ScopedFiles resourceType="tracking_incident" resourceId={data.id} canUpload={farmer}/>
  </>}
 </section>
}
