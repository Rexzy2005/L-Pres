"use client";

import { useCallback,useEffect,useState } from "react";
import { ClipboardList,Radio,Shield } from "lucide-react";
import { live,type LiveActor } from "@/lib/ilms-live-client";
import { Select } from "@/components/ilms/select";
import { DeviceLive } from "./tracking-device";
import { ClaimTracker } from "./tracking-claim";
import { IncidentsLive } from "./tracking-incidents";
import { TrackerAdmin } from "./tracking-admin";
import { action,card,Empty,Failure,Header,secondary } from "./tracking-layout";
import { type Animal,type Device,type Farm,type IncidentDetail,type Latest,type Page,endpoint,errorText,farmPath,pathFor } from "./tracking-types";

type DeepLink={farm?:string;incident?:string;device?:string};
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
const unique=<T extends {id:string}>(items:T[])=>Array.from(new Map(items.map(i=>[i.id,i])).values());
export function TrackingLive({actor,section}:{actor:LiveActor;section:string}){
 return <TrackingHub key={actor.id+":"+section} actor={actor} section={section}/>;
}

function TrackingHub({actor,section}:{actor:LiveActor;section:string}){
 const role=actor.domainRole??actor.role;
 const farmer=role==="farmer"||role==="livestock-farmer";
 const admin=role==="admin";
 const security=role==="security";
 const [farms,setFarms]=useState<Farm[]>([]);
 const [farmId,setFarmId]=useState("");
 const [deep,setDeep]=useState<DeepLink>({});
 const [after,setAfter]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [paging,setPaging]=useState(false);
 const [error,setError]=useState("");
 const [version,setVersion]=useState(0);
 useEffect(()=>{
  if(!farmer&&!security&&!admin)return;
  let active=true;
  setLoading(true);setError("");
  async function load(){
   const params=new URLSearchParams(window.location.search),args:DeepLink={};
   const get=(name:string)=>{const v=params.get(name);return v&&uuid.test(v)?v:undefined};
   args.incident=get("incident")??get("incident_id");args.device=get("device")??get("device_id");args.farm=get("farm");
   const hash=window.location.hash.replace(/^#/,"");
   if(!args.incident&&hash.startsWith("incident-")&&uuid.test(hash.slice(9)))args.incident=hash.slice(9);
   if(!args.farm){
    if(args.incident&&!admin){
     try{args.farm=(await live<IncidentDetail>(endpoint("/incidents/"+args.incident))).farm_id;}catch{args.incident=undefined}
    }else if(args.device&&!admin){
     try{args.farm=(await live<Latest>(pathFor(args.device,"/latest"))).farm_id;}catch{args.device=undefined}
    }
   }
   let page=await live<Page<Farm>>(endpoint("/farms?limit=100"));
   let items=page.items;
   while(active&&args.farm&&!items.some(f=>f.id===args.farm)&&page.next_after){
    page=await live<Page<Farm>>(endpoint("/farms?limit=100&after="+page.next_after));items=unique([...items,...page.items]);
   }
   if(active){setDeep(args);setFarms(items);setAfter(page.next_after);setFarmId(cur=>items.some(f=>f.id===cur)?cur:items.find(f=>f.id===args.farm)?.id??items[0]?.id??"");}
  }
  void load().catch(e=>{if(active)setError(errorText(e));}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false};
 },[farmer,security,admin,version]);
 async function more(){
  if(!after||paging)return;
  setPaging(true);
  try{const p=await live<Page<Farm>>(endpoint("/farms?limit=100&after="+after));setFarms(old=>unique([...old,...p.items]));setAfter(p.next_after);}
  catch(e){setError(errorText(e))}
  finally{setPaging(false);}
 }
 if(!farmer&&!security&&!admin)return <Empty>This role cannot access livestock tracking.</Empty>;
 const farm=farms.find(f=>f.id===farmId);
 return <div className="grid min-w-0 gap-4">
  <section className={card}>
   <Header title={admin?"Tracker administration":"Tracking workspace"} detail={admin?"Manage devices and officer assignments without exposing farm locations.":"See last reported tracker data and manage livestock incidents."}/>
   <Failure text={error}/>
   {loading&&<p role="status" className="text-sm text-[#426458]">Loading authorized farms…</p>}
   {error&&<button type="button" className={secondary} onClick={()=>setVersion(v=>v+1)}>Retry loading farms</button>}
   {!loading&&!error&&farms.length===0&&<Empty>{farmer?"No active livestock farms are linked to your account yet.":security?"No livestock security assignments are available.":"No livestock farms are available in your authorized district."}</Empty>}
   {farms.length>0&&<div className="max-w-lg"><Select label="Livestock farm" value={farmId} onValueChange={setFarmId} options={farms.map(f=>({value:f.id,label:f.name+" · "+f.district}))}/></div>}
   {after&&<button type="button" className={secondary+" mt-2"} disabled={paging} onClick={()=>void more()}>Load more farms</button>}
  </section>
  {!loading&&farm&&<FarmTracking key={farm.id} farm={farm} farmer={farmer} admin={admin} security={security} deep={deep.farm===farm.id?deep:{}} section={section}/>}
 </div>
}

function FarmTracking({farm,farmer,admin,security,deep,section}:{farm:Farm;farmer:boolean;admin:boolean;security:boolean;deep:DeepLink;section:string}){
 const canTrack=farm.may_view_locations&&!admin;
 const [tab,setTab]=useState<"devices"|"incidents">(deep.incident||section==="incidents"||!canTrack?"incidents":"devices");
 const [devices,setDevices]=useState<Device[]>([]);
 const [animals,setAnimals]=useState<Animal[]>([]);
 const [deviceId,setDeviceId]=useState(deep.device??"");
 const [claimed,setClaimed]=useState("");
 const [after,setAfter]=useState<string|null>(null);
 const [error,setError]=useState("");
 const [animalError,setAnimalError]=useState("");
 const [loading,setLoading]=useState(true);
 const [paging,setPaging]=useState(false);
 const [deviceVersion,setDeviceVersion]=useState(0);
 const reload=useCallback(()=>setDeviceVersion(v=>v+1),[]);
 useEffect(()=>{
  if(!canTrack&&!admin)return;
  let active=true;setError("");setLoading(true);
  async function load(){
   const path=farmPath(farm.id,"/devices?limit=100"+(admin?"&metadata_only=true":""));
   let page=await live<Page<Device>>(path),rows=page.items;
   const requested=claimed||deep.device;
   while(active&&requested&&!rows.some(d=>d.id===requested)&&page.next_after){
    page=await live<Page<Device>>(path+"&after="+page.next_after);rows=unique([...rows,...page.items]);
   }
   if(active){setDevices(rows);setAfter(page.next_after);setDeviceId(cur=>(claimed&&rows.some(d=>d.id===claimed)?claimed:rows.some(d=>d.id===cur)?cur:rows.find(d=>d.id===requested)?.id??rows[0]?.id??""));}
  }
  void load().catch(e=>{if(active){setDevices([]);setDeviceId("");setError(errorText(e));}}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false};
 },[canTrack,admin,farm.id,deviceVersion,deep.device,claimed]);
 useEffect(()=>{
  if(!farmer)return;
  let current=true;
  async function load(){
   let cursor=0;let records:Animal[]=[];
   while(current){
    const page=await live<Animal[]>("/animals?farm_id="+encodeURIComponent(farm.id)+"&limit=200&offset="+cursor);
    records=records.concat(page);
    if(current)setAnimals(records);
    if(page.length<200||cursor>=99800)break;
    cursor+=200;
   }
  }
  void load().catch(e=>{if(current)setAnimalError(errorText(e));});
  return()=>{current=false};
 },[farmer,farm.id]);
 async function more(){
  if(!after||paging)return;
  setPaging(true);
  try{const p=await live<Page<Device>>(farmPath(farm.id,"/devices?limit=100"+(admin?"&metadata_only=true":"")+"&after="+after));setDevices(old=>unique([...old,...p.items]));setAfter(p.next_after);}
  catch(e){setError(errorText(e))}
  finally{setPaging(false);}
 }
 const device=devices.find(d=>d.id===deviceId);
 if(admin)return <div className="grid gap-4"><Failure text={error}/>{loading&&!devices.length?<p role="status">Loading tracker inventory…</p>:<TrackerAdmin farm={farm} devices={devices} reload={reload}/>}
 {after&&<div><button type="button" className={secondary} disabled={paging} onClick={()=>void more()}>Load more devices</button></div>}</div>;
 return <div className="grid min-w-0 gap-4">
  {canTrack&&<nav aria-label="Tracking views" className="flex flex-wrap gap-2"><button type="button" aria-pressed={tab==="devices"} className={tab==="devices"?action:secondary} onClick={()=>setTab("devices")}><Radio size={17}/> Devices</button>
   <button type="button" aria-pressed={tab==="incidents"} className={tab==="incidents"?action:secondary} onClick={()=>setTab("incidents")}><ClipboardList size={17}/> Incidents</button></nav>}
  {animalError&&<Failure text={"Livestock list could not be loaded: "+animalError}/>}
  {tab==="incidents"&&<><IncidentsLive farm={farm} animals={animals} farmer={farmer} deepLink={deep.incident}/>{security&&!canTrack&&<p className="flex items-center gap-2 rounded-lg bg-[#eef5ef] p-3 text-sm text-[#426155]"><Shield size={16}/> Your case assignment does not give access to precise locations.</p>}</>}
  {tab==="devices"&&canTrack&&<>
   <section className={card}><Header title="Registered trackers" detail="Location data appears after an enrolled tracker has sent valid reports."/><Failure text={error}/>
    {error&&<button type="button" className={secondary} onClick={reload}>Retry tracker list</button>}
    {loading&&!devices.length&&<p role="status">Loading tracker inventory…</p>}
    {!loading&&!error&&!devices.length&&<Empty>No trackers have been provisioned for this farm.</Empty>}
    {devices.length>0&&<div className="max-w-md"><Select label="Tracker" value={deviceId} onValueChange={id=>{setClaimed("");setDeviceId(id);}} options={devices.map(d=>({value:d.id,label:d.serial+" · "+d.status}))}/></div>}
    {after&&<button type="button" className={secondary+" mt-3"} disabled={paging} onClick={()=>void more()}>Load more devices</button>}
   </section>
   {farmer&&<ClaimTracker farmId={farm.id} onClaim={id=>{setClaimed(id);setDeviceId(id);reload();}}/>}
   {claimed&&!loading&&devices.some(d=>d.id===claimed)&&<p role="status" className="text-sm text-[#246142]">Tracker claimed. Choose the animal you want to pair it with.</p>}
   {device&&<DeviceLive key={device.id} device={device} animals={animals} canEdit={farmer} reload={reload}/>}
  </>}
 </div>;
}
