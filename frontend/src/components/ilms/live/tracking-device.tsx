"use client";

import { useEffect,useRef,useState,type FormEvent } from "react";
import { BatteryMedium,Clock3,MapPin,Radio,Shield } from "lucide-react";
import { live } from "@/lib/ilms-live-client";
import { Select } from "@/components/ilms/select";
import { TrackingMap } from "./tracking-map";
import { action,card,dismiss,Empty,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { type Animal,type Association,type BeforePage,type Device,type Latest,type Point,type Signal,type Update,capabilities,errorText,eventLabels,pathFor,stamp } from "./tracking-types";

const emptyPosition = "No valid position recorded";
const freshness:Record<string,string>={recent:"Recent fix",stale:"Stale fix",unknown:"Freshness not configured",unavailable:"No position"};
const connection:Record<string,string>={reporting:"Reporting",offline:"Reported offline",unknown:"Connection unknown"};

export function DeviceLive({device,animals,canEdit,reload}:{device:Device;animals:Animal[];canEdit:boolean;reload:()=>void}){
 const [latest,setLatest]=useState<Latest>();
 const [history,setHistory]=useState<Point[]>([]);
 const [signals,setSignals]=useState<Signal[]>([]);
 const [pairings,setPairings]=useState<Association[]>([]);
 const [before,setBefore]=useState<number|null>(null);
 const [associationBefore,setAssociationBefore]=useState<string|null>(null);
 const [historyAssociation,setHistoryAssociation]=useState("");
 const [error,setError]=useState("");
 const [saveError,setSaveError]=useState("");
 const [busy,setBusy]=useState(false);
 const [revision,setRevision]=useState(0);
 const [updated,setUpdated]=useState("");
 const [target,setTarget]=useState<"animal"|"site">("animal");
 const cursor=useRef(0);
 const inFlight=useRef(false);
 const deviceId=device.id;
 useEffect(()=>{
  let cancelled=false;
  cursor.current=0;
  setLatest(undefined);setHistory([]);setSignals([]);setPairings([]);setBefore(null);setAssociationBefore(null);setError("");setHistoryAssociation("");
  const route=(s:string)=>pathFor(deviceId,s);
  let refreshHistory=false;
  async function open(){
   try{
    const [snapshot,events,associations]=await Promise.all([live<Latest>(route("/latest")),live<BeforePage<Point,number>>(route("/history?limit=50")),live<BeforePage<Association,string>>(route("/associations?limit=50"))]);
    if(cancelled)return;
    cursor.current=snapshot.cursor;
    setLatest(snapshot);setHistory(events.items);setBefore(events.next_before);setPairings(associations.items);setAssociationBefore(associations.next_before);
    const oldest=events.items.at(-1)?.cursor;
    if(oldest){
     const recent=await live<Update>(route("/updates?limit=100&after="+Math.max(0,oldest-1)));
     if(!cancelled)setSignals(recent.signals);
    }
   }catch(e){if(!cancelled){setLatest(undefined);setHistory([]);setPairings([]);setSignals([]);setBefore(null);setError(errorText(e));refreshHistory=true;}}
  }
  let polling=false;
  async function poll(){
   if(polling||cancelled||document.hidden||initial)return;
   polling=true;
   try{
    if(refreshHistory){refreshHistory=false;await open();return}
    const batch=await live<Update>(route("/updates?limit=50&after="+cursor.current));
    const snapshot=await live<Latest>(route("/latest"));
    if(cancelled)return;
    cursor.current=batch.after;
    setLatest(snapshot);setError("");
    if(batch.items.length)setHistory(h=>Array.from(new Map([...batch.items,...h].map(e=>[e.cursor,e])).values()).sort((a,b)=>b.cursor-a.cursor));
    if(batch.signals.length)setSignals(s=>Array.from(new Map([...batch.signals,...s].map(e=>[e.id,e])).values()).sort((a,b)=>b.id-a.id).slice(0,50));
   }catch(e){if(!cancelled){setLatest(undefined);setHistory([]);setPairings([]);setSignals([]);setBefore(null);setError(errorText(e));refreshHistory=true;}}
   finally{polling=false}
  }
  let initial=true;
  void open().finally(()=>{initial=false});
  const timer=window.setInterval(()=>void poll(),15000);
  const resume=()=>{if(!document.hidden)void poll()};
  document.addEventListener("visibilitychange",resume);
  return()=>{cancelled=true;window.clearInterval(timer);document.removeEventListener("visibilitychange",resume)};
 },[deviceId,revision]);

 async function moreHistory(){
  if(before===null||inFlight.current)return;
  inFlight.current=true;
  try{
   const page=await live<BeforePage<Point,number>>(pathFor(deviceId,"/history?limit=50&before="+before));
   setHistory(h=>Array.from(new Map([...h,...page.items].map(e=>[e.cursor,e])).values()).sort((a,b)=>b.cursor-a.cursor));setBefore(page.next_before);
  }catch(e){setError(errorText(e))}finally{inFlight.current=false}
 }
 async function moreAssociations(){
  if(associationBefore===null||inFlight.current)return;
  inFlight.current=true;
  try{
   const page=await live<BeforePage<Association,string>>(pathFor(deviceId,"/associations?limit=50&before="+encodeURIComponent(associationBefore)));
   setPairings(old=>Array.from(new Map([...old,...page.items].map(a=>[a.id,a])).values()));setAssociationBefore(page.next_before);
  }catch(e){setError(errorText(e))}finally{inFlight.current=false}
 }
 async function change(path:string,method:"PUT"|"DELETE",data?:unknown){
  if(inFlight.current)return;
  inFlight.current=true;setBusy(true);setSaveError("");setUpdated("");
  try{await live(pathFor(deviceId,path),{method,data});setUpdated("Saved.");setRevision(r=>r+1);reload();}
  catch(e){setSaveError(errorText(e))}
  finally{inFlight.current=false;setBusy(false)}
 }
 function pair(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  const data=new FormData(e.currentTarget);
  if(target==="animal"&&!data.get("animal_id"))return setSaveError("Choose an identified animal.");
  void change("/association","PUT",target==="animal"?{animal_id:data.get("animal_id")}:{site_name:data.get("site_name")});
 }
 function zone(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const data=new FormData(e.currentTarget);
  if(data.get("latitude")===""||data.get("longitude")==="")return setSaveError("Enter both coordinates.");
  void change("/safe-zone","PUT",{name:data.get("name"),latitude:Number(data.get("latitude")),longitude:Number(data.get("longitude")),radius_m:Number(data.get("radius_m"))});
 }
 const current=latest?.association;
 const names=new Map(animals.map(a=>[a.id,a.name]));
 const associationLabel=(a:Association)=>a.site_name||(a.animal_id?names.get(a.animal_id)||"Registered animal":"Pairing");
 const activePair=historyAssociation||current?.id||"";
 const shown=activePair?history.filter(p=>p.association_id===activePair):[];
 const picture=activePair===current?.id?latest?.position??null:null;
 const realZone=activePair===current?.id?latest?.safe_zone??null:null;
 const liveEvents=shown;
 const mayManage=canEdit&&device.status!=="revoked";
 return <div className="grid min-w-0 gap-4">
  <Failure text={error}/>
  {error&&<div><button type="button" className={secondary} onClick={()=>setRevision(r=>r+1)}>Retry connection</button></div>}
  {!latest&&!error&&<p role="status" className="text-sm text-[#4d695b]">Loading tracker records…</p>}
  {latest&&<section className={card}>
   <Header title={latest.serial} detail={current?"Currently linked to "+associationLabel(current):"No livestock or site is currently linked."}/>
   <dl className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
    <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="flex items-center gap-1.5 text-[#4d675a]"><MapPin size={15}/> Location</dt><dd className="mt-1 font-semibold">{latest.position?freshness[latest.freshness]??latest.freshness:emptyPosition}</dd></div>
    <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="flex items-center gap-1.5 text-[#4d675a]"><Radio size={15}/> Connection</dt><dd className="mt-1 font-semibold">{connection[latest.connection]??latest.connection}</dd></div>
    <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="flex items-center gap-1.5 text-[#4d675a]"><BatteryMedium size={15}/> Battery</dt><dd className="mt-1 font-semibold">{latest.capabilities.includes("battery")?(latest.battery===null?"Not reported":latest.battery+"%"):"Not supported"}</dd></div>
   </dl>
   <p className="mb-4 flex items-start gap-2 text-sm text-[#4d675a]"><Clock3 size={16} className="mt-0.5 shrink-0"/> Last fix: {stamp(latest.position?.at)}. Last message received: {stamp(latest.last_received_at)}.</p>
   {(pairings.length>0||current)&&<div className="mb-4 max-w-md"><Select label="Pairing history" value={activePair} options={Array.from(new Map([...(current?[current]:[]),...pairings].map(a=>[a.id,a])).values()).map(a=>({value:a.id,label:associationLabel(a)+(a.ended_at?" · ended "+stamp(a.ended_at):" · active")}))} onValueChange={setHistoryAssociation}/></div>}
   {associationBefore&&<button type="button" className={secondary+" mb-4"} onClick={()=>void moreAssociations()}>Load earlier pairings</button>}
   {latest.capabilities.includes("coordinates")&&<TrackingMap key={activePair} records={shown} latest={picture} zone={realZone}/>}
   <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-[#205840]">Tracker event history</summary>
    {liveEvents.length>0?<ol className="mt-2 divide-y divide-[#e4ece6]">{liveEvents.map(p=><li key={p.cursor} className="flex flex-wrap justify-between gap-2 p-2 text-sm"><span>{eventLabels[p.kind]??p.kind}{p.battery!==null?" · "+p.battery+"%":""}</span><time dateTime={p.at}>{stamp(p.at)}</time></li>)}</ol>:<div className="mt-2"><Empty>No events have been recorded for this pairing.</Empty></div>}
    {before!==null&&<button type="button" className={secondary+" mt-2"} onClick={()=>void moreHistory()}>Load older events</button>}
   </details>
   {signals.length>0&&<div className="mt-4 rounded-lg bg-[#edf5ef] p-3 text-sm"><p className="mb-2 font-semibold">New security signals</p><ul className="space-y-1">{signals.map(s=><li key={s.id}>{eventLabels[s.kind]??s.kind} · {stamp(s.at)}</li>)}</ul></div>}
  </section>}
  {mayManage&&latest&&<section className={card}>
   <Header title="Tracker assignment" detail="Pair only to an animal with a current identifier, or to a site if this tracker supports site events."/>
   <form onSubmit={pair} className="grid gap-3" key={latest.association?.id??"unpaired"}>
    {device.capabilities.includes("site-events")&&<Select label="Assignment type" value={target} onValueChange={v=>setTarget(v==="site"?"site":"animal")} options={[{value:"animal",label:"Individual animal"},{value:"site",label:"Site or gate"}]}/>}
    {target==="animal"?<Select label="Animal" name="animal_id" required defaultValue={latest.association?.animal_id??""} options={animals.filter(a=>a.kind==="individual"&&a.status==="active").map(a=>({value:a.id,label:a.name}))}/>:<Field label="Site name"><input name="site_name" className={field} maxLength={120} required defaultValue={latest.association?.site_name??""}/></Field>}
    <div className="flex flex-wrap gap-2"><button type="submit" className={action} disabled={busy}>{current?"Change assignment":"Pair enrolled tracker"}</button>
      {current&&<button type="button" className={secondary} disabled={busy} onClick={()=>void change("/association","DELETE")}>End assignment</button>}</div>
   </form>
  </section>}
  {mayManage&&latest?.capabilities.includes("coordinates")&&<section className={card}>
   <Header title="Safe zone" detail="Set a circular zone around a known position. ILMS needs suitable tracker accuracy to detect a boundary crossing."/>
   <form onSubmit={zone} className={grid} key={latest.safe_zone?.updated_at??"new"}>
    <Field label="Zone name"><input name="name" className={field} maxLength={120} required defaultValue={latest.safe_zone?.name??""}/></Field>
    <Field label="Radius in metres"><input name="radius_m" className={field} type="number" min="1" max="100000" step="any" required defaultValue={latest.safe_zone?.radius_m}/></Field>
    <Field label="Latitude"><input name="latitude" className={field} type="number" min="-90" max="90" step="any" required defaultValue={latest.safe_zone?.latitude}/></Field>
    <Field label="Longitude"><input name="longitude" className={field} type="number" min="-180" max="180" step="any" required defaultValue={latest.safe_zone?.longitude}/></Field>
    <div className="flex flex-wrap gap-2 sm:col-span-2"><button type="submit" className={action} disabled={busy}><Shield size={16}/> Save safe zone</button>{latest.safe_zone&&<button type="button" className={dismiss} disabled={busy} onClick={()=>void change("/safe-zone","DELETE")}>Remove zone</button>}</div>
   </form>
  </section>}
  {latest&&<p className="text-xs text-[#527063]">Configured capabilities: {latest.capabilities.map(c=>capabilities[c]??c).join(", ")}.</p>}
  <Failure text={saveError}/>{updated&&<p role="status" className="text-sm text-[#246142]">{updated}</p>}
 </div>
}
