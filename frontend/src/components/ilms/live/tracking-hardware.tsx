"use client";

import { useEffect,useId,useRef,useState,type FormEvent,type ReactNode } from "react";
import { Bell,ChevronDown,Clock3,LocateFixed,Radio,RefreshCw,Settings2,Smartphone } from "lucide-react";
import { live,LiveError } from "@/lib/ilms-live-client";
import { action,card,Empty,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { errorText,pathFor,stamp } from "./tracking-types";

type Hardware={
 connection_status:string|null;last_seen_at:string|null;last_fix_at:string|null;gps_valid:boolean|null;
 battery_percent:number|null;transport_status:string|null;
 commands_enabled?:boolean;settings_enabled?:boolean;sms_supported?:boolean;
 display_name?:string|null;firmware_version?:string|null;
};
type Settings={reporting_interval_seconds:number|null;heartbeat_interval_seconds:number|null;version:number;published_version?:number;applied_version:number|null;status:string};
const appOptions={in_app_on_breach:"Leaves safe zone",in_app_on_return:"Returns to safe zone",in_app_on_low_battery:"Low battery",in_app_on_offline:"Connection lost",in_app_on_reconnect:"Reconnects",in_app_on_gps_loss:"GPS fix lost"} as const;
const smsOptions={sms_on_breach:"Leaves safe zone",sms_on_return:"Returns to safe zone",sms_on_low_battery:"Low battery",sms_on_gps_loss:"GPS fix lost"} as const;
type Preferences={in_app_enabled:boolean;sms_enabled:boolean;recipient:string|null} &
 Partial<Record<keyof typeof appOptions|keyof typeof smsOptions,boolean>>;

type Kind="request_location"|"request_status";
type Command={id:string;kind:string;status:string;created_at:string;updated_at:string};
type Alert={id:number;kind:string;created_at:string;read_at:string|null};
type Delivery={id:string;event_type:string;status:string;last_reported_at:string;recipient_last_four:string|null};
type Page<T>={items:T[];next_before:string|number|null};
const commands:Record<string,string>={request_location:"Request location",request_status:"Request device status",restart:"Restart"};
const commandState:Record<string,string>={
 pending:"Queued",queued:"Queued",published:"Sent to broker",acknowledged:"Device acknowledged",succeeded:"Device completed",
 successful:"Device completed",completed:"Device completed",failed:"Failed",expired:"Expired",cancelled:"Cancelled",
};
const knownLabel=(value:string|null|undefined)=>(value??"Not reported").replace(/[_-]+/g," ").replace(/^./,x=>x.toUpperCase());
const unavailable=(e:unknown)=>e instanceof LiveError&&(e.status===404||e.status===405||e.status===501);
const same=<T extends {id:string|number}>(rows:T[])=>Array.from(new Map(rows.map(r=>[r.id,r])).values());

function Disclosure({title,icon,children}:{title:string;icon:ReactNode;children:ReactNode}){
 const [open,setOpen]=useState(false);
 return <details className={card+" group"} open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-lg text-sm font-semibold text-[#183929] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#236146] [&::-webkit-details-marker]:hidden">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#edf5ef] text-[#236146]">{icon}</span><span className="min-w-0 flex-1">{title}</span>
    <ChevronDown size={18} className="shrink-0 text-[#527063] transition-transform group-open:rotate-180 motion-reduce:transition-none"/>
   </summary>
   {open&&<div className="mt-4">{children}</div>}
 </details>;
}

function useRead<T>(deviceId:string,route:string,interval?:number){
 const [value,setValue]=useState<T>();
 const [error,setError]=useState("");
 const [missing,setMissing]=useState(false);
 const [revision,refresh]=useState(0);
 useEffect(()=>{
  let active=true,busy=false;
  async function poll(){
   if(busy)return;busy=true;
   try{const state=await live<T>(pathFor(deviceId,route));if(active){setValue(state);setError("");setMissing(false);}}
   catch(e){if(active){setValue(undefined);setMissing(unavailable(e));setError(unavailable(e)?"This feature is not available for this tracker.":errorText(e));}}
   finally{busy=false;}
  }
  void poll();
  const timer=interval?window.setInterval(()=>{if(!document.hidden)void poll()},interval):null;
  return()=>{active=false;if(timer!==null)window.clearInterval(timer)};
 },[deviceId,route,interval,revision]);
 return {value,error,missing,reload:()=>refresh(x=>x+1)};
}

function Wait({error,reload}:{error:string;reload:()=>void}){
 return error?<div className="space-y-2"><Failure text={error}/><button type="button" className={secondary} onClick={reload}>Retry loading</button></div>:<p role="status" className="text-sm text-[#4d675a]">Loading tracker data…</p>;
}

export function TrackingHardware({deviceId,coordinates}:{deviceId:string;coordinates:boolean}){
 const {value,error,missing,reload}=useRead<Hardware>(deviceId,"/hardware",15000);
 if(missing)return null; // Older deployments and non-native trackers retain the registered-tracker experience.
 const broker=value?.transport_status;
 const enabled=broker==="configured"||broker==="ready"||broker==="connected"||broker==="operational"||broker==="enabled";
 return <div className="grid min-w-0 gap-3">
  <section className={card}>
   <Header title="Collar connection" detail="This shows the last information your collar sent, not continuous tracking."/>
   {!value?<Wait error={error} reload={reload}/>:<>
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
     <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="text-[#4d675a]">Device connection</dt><dd className="mt-1 break-words font-semibold">{value.connection_status?knownLabel(value.connection_status):"Not reported"}</dd></div>
     <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="text-[#4d675a]">GPS reported</dt><dd className="mt-1 break-words font-semibold">{value.gps_valid===true?"Valid fix":value.gps_valid===false?"No valid fix":"Not reported"}</dd></div>
     <div className="rounded-xl bg-[#eef5ef] p-3 text-sm"><dt className="text-[#4d675a]">Battery</dt><dd className="mt-1 font-semibold">{value.battery_percent==null?"Not reported":value.battery_percent+"%"}</dd></div>
    </dl>
    <p className="mt-3 flex items-start gap-2 text-sm text-[#4d675a]"><Clock3 size={16} className="mt-0.5 shrink-0"/> <span>Last device event: {stamp(value.last_seen_at)}. Last valid fix: {stamp(value.last_fix_at)}.</span></p>
    {(value.display_name||value.firmware_version)&&<p className="mt-2 break-words text-sm text-[#4d675a]">{[value.display_name,value.firmware_version&&"Firmware "+value.firmware_version].filter(Boolean).join(" · ")}</p>}
    {!enabled&&<p className="mt-3 rounded-lg bg-[#f4f1e7] px-3 py-2 text-sm text-[#635126]">Collar messaging is not ready. A saved change will not reach the collar until the connection is enabled.</p>}
   </>}
  </section>
  {value&&<>
   <Disclosure title="Request a location or status check" icon={<Radio size={18}/>}><CommandPanel deviceId={deviceId} coordinates={coordinates} enabled={value.commands_enabled??enabled}/></Disclosure>
   {value.settings_enabled!==false&&<Disclosure title="Tracking settings" icon={<Settings2 size={18}/>}><SettingsPanel deviceId={deviceId}/></Disclosure>}
   <Disclosure title="Alert preferences" icon={<Bell size={18}/>}><PreferencesPanel deviceId={deviceId} enabled={value.settings_enabled??enabled} smsSupported={value.sms_supported}/></Disclosure>
   <Disclosure title="Tracking alerts" icon={<Bell size={18}/>}><TrackingAlerts deviceId={deviceId}/></Disclosure>
   {value.sms_supported!==false&&<Disclosure title="Collar SMS history" icon={<Smartphone size={18}/>}><SmsHistory deviceId={deviceId}/></Disclosure>}
  </>}
 </div>;
}

function CommandPanel({deviceId,enabled,coordinates}:{deviceId:string;enabled:boolean;coordinates:boolean}){
 const data=useRead<Page<Command>>(deviceId,"/commands?limit=15",7000);
 const [recent,setRecent]=useState<Command>();
 const [error,setError]=useState("");
 const [pending,setPending]=useState<Kind>();
 const locked=useRef(false);
 const history=same([...(data.value?.items??[]),...(recent&&!(data.value?.items??[]).some(c=>c.id===recent.id)?[recent]:[])]).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
 async function send(kind:Kind){
  if(!enabled||locked.current)return;
  locked.current=true;setPending(kind);setError("");
  try{const result=await live<Command>(pathFor(deviceId,"/commands"),{method:"POST",data:{kind}});setRecent(result);data.reload();}
  catch(e){setError(errorText(e)+" Check the request history before trying again.");}
  finally{locked.current=false;setPending(undefined);}
 }
 return <div className="grid gap-3">
  <p className="text-sm text-[#4d675a]">A request does not refresh the map until a new fix arrives. A device acknowledgement is not proof of a new location.</p>
  {!enabled&&<Empty>Requests are unavailable until collar messaging is enabled.</Empty>}
  <div className="flex flex-wrap gap-2">
   {coordinates&&<button type="button" className={action} disabled={!enabled||!!pending} onClick={()=>void send("request_location")}><LocateFixed size={17}/> {pending==="request_location"?"Submitting…":"Request location"}</button>}
   <button type="button" className={secondary} disabled={!enabled||!!pending} onClick={()=>void send("request_status")}><RefreshCw size={16}/> {pending==="request_status"?"Submitting…":"Request device status"}</button>
  </div>
  <Failure text={error}/>
  {!data.value?<Wait error={data.error} reload={data.reload}/>:history.length===0?<Empty>No requests have been recorded.</Empty>:null}
  {history.length>0&&<ul className="divide-y divide-[#dfebe2]" aria-label="Recent tracker requests">{history.map(c=><li key={c.id} className="flex min-w-0 flex-wrap items-start justify-between gap-2 py-2 text-sm">
   <div><p className="font-medium text-[#183929]">{commands[c.kind]??knownLabel(c.kind)}</p><time className="text-[#4d675a]" dateTime={c.created_at}>{stamp(c.created_at)}</time></div>
   <span className="rounded-lg bg-[#eef5ef] px-2 py-1 text-xs font-semibold text-[#24563f]">{commandState[c.status]??knownLabel(c.status)}</span>
  </li>)}</ul>}
 </div>;
}

function SettingsPanel({deviceId}:{deviceId:string}){
 const data=useRead<Settings>(deviceId,"/settings",10000);
 const [submitted,setSubmitted]=useState<Settings>();
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const remote=data.value;
 const value=remote&&(!submitted||(remote.version??0)>=(submitted.version??0))?remote:submitted;
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;
  const values=new FormData(e.currentTarget);
  const reporting=Number(values.get("reporting")),heartbeat=Number(values.get("heartbeat"));
  if(!Number.isSafeInteger(reporting)||reporting<10||reporting>86400||!Number.isSafeInteger(heartbeat)||heartbeat<10||heartbeat>86400){setError("Enter both intervals between 10 and 86,400 seconds.");return;}
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{const saved=await live<Settings>(pathFor(deviceId,"/settings"),{method:"PUT",data:{reporting_interval_seconds:reporting,heartbeat_interval_seconds:heartbeat}});setSubmitted(saved);setMessage("Settings saved in ILMS. Wait for confirmation from the collar.");data.reload();}
  catch(e){setError(errorText(e));}
  finally{lock.current=false;setBusy(false);}
 }
 if(!value)return <Wait error={data.error} reload={data.reload}/>;
 const applied=value.applied_version!=null&&value.version>0&&value.applied_version===value.version;
 return <div className="grid gap-3">
  <div className="rounded-lg bg-[#eef5ef] px-3 py-2 text-sm text-[#24563f]">
   <p className="font-semibold">{applied?"Confirmed by collar":value.status==="failed"?"Collar did not apply settings":value.version===0?"No settings saved":"Not yet confirmed by collar"}</p>
   <p>Saved version: {value.version||"Not set"}. Published version: {value.published_version||"Not sent"}. Applied version: {value.applied_version||"Not reported"}.</p>
  </div>
  <form onSubmit={save} key={value.version??"unset"} className={grid}>
   <Field label="Location interval in seconds"><input name="reporting" type="number" min={10} max={86400} step={1} required defaultValue={value.reporting_interval_seconds??""} className={field}/></Field>
   <Field label="Status interval in seconds"><input name="heartbeat" type="number" min={10} max={86400} step={1} required defaultValue={value.heartbeat_interval_seconds??""} className={field}/></Field>
   <div className="sm:col-span-2"><button disabled={busy} type="submit" className={action}>{busy?"Saving…":"Save tracking settings"}</button></div>
  </form>
  <Failure text={error||data.error}/>{message&&<p role="status" className="text-sm text-[#246142]">{message}</p>}
 </div>;
}

function PreferencesPanel({deviceId,enabled:allowEdit,smsSupported}:{deviceId:string;enabled:boolean;smsSupported?:boolean}){
 const data=useRead<Preferences>(deviceId,"/notification-preferences");
 const [stored,setStored]=useState<Preferences>();
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const lock=useRef(false);
 const value=stored??data.value;
 const help=useId();
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current||!allowEdit)return;
  const form=e.currentTarget;
  const values=new FormData(form);
  const changeRecipient=String(values.get("recipient")??"").trim();
  const enabled=values.get("sms")==="on";
  if(changeRecipient&&!/^\+[1-9]\d{7,14}$/.test(changeRecipient)){setError("Enter an international number such as +234 followed by the phone number without its leading zero.");return;}
  if(enabled&&!changeRecipient&&!value?.recipient){setError("Add a phone number before enabling collar SMS.");return;}
  lock.current=true;setBusy(true);setError("");setMessage("");
  try{
   const saved=await live<Preferences>(pathFor(deviceId,"/notification-preferences"),{method:"PUT",data:{
    in_app_enabled:values.get("website")==="on",
    ...Object.fromEntries(Object.keys(appOptions).map(key=>[key,values.get(key)==="on"])),
    ...(smsSupported===false?{}:{
     sms_enabled:enabled,
     ...Object.fromEntries(Object.keys(smsOptions).map(key=>[key,values.get(key)==="on"])),
     ...(changeRecipient||enabled&&value?.recipient?{recipient:changeRecipient||value?.recipient}:{})
    })
   }});
   setStored(saved);const recipient=form.elements.namedItem("recipient");if(recipient instanceof HTMLInputElement)recipient.value="";setMessage("Alert preferences saved in ILMS. SMS delivery is confirmed separately.");
  }catch(e){setError(errorText(e));}
  finally{lock.current=false;setBusy(false);}
 }
 if(!value)return <Wait error={data.error} reload={data.reload}/>;
 if(!allowEdit)return <Empty>Alert settings will become available when this collar is activated and messaging is configured.</Empty>;
 return <form onSubmit={save} className="grid gap-3">
  <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-[#244534]"><input type="checkbox" className="size-5 accent-[#236146]" name="website" defaultChecked={value.in_app_enabled}/> In-app alerts</label>
  <fieldset className="grid gap-x-4 gap-y-1 rounded-lg bg-[#eef5ef] p-3 sm:grid-cols-2"><legend className="px-1 text-xs font-semibold text-[#244534]">In-app events</legend>
   {Object.entries(appOptions).map(([key,label])=><label key={key} className="flex min-h-11 items-center gap-2 text-sm text-[#244534]"><input type="checkbox" name={key} className="size-5 accent-[#236146]" defaultChecked={!!value[key as keyof typeof appOptions]}/> {label}</label>)}
  </fieldset>
  {smsSupported!==false&&<>
   <label className="flex min-h-11 items-center gap-3 text-sm font-semibold text-[#244534]"><input type="checkbox" className="size-5 accent-[#236146]" name="sms" defaultChecked={value.sms_enabled}/> Collar SMS alerts</label>
   <Field label="Set or replace the SMS number"><input name="recipient" type="tel" autoComplete="off" placeholder="+234…" maxLength={16} aria-describedby={help} className={field}/></Field>
   <p id={help} className="text-xs text-[#4d675a]">{value.recipient?"Number ending "+value.recipient.slice(-4)+" is stored. Leave blank to keep it.":"Use international format, starting with +234 for a Nigerian number."}</p>
   <fieldset className="grid gap-x-4 gap-y-1 rounded-lg bg-[#eef5ef] p-3 sm:grid-cols-2"><legend className="px-1 text-xs font-semibold text-[#244534]">SMS events</legend>
    {Object.entries(smsOptions).map(([key,label])=><label key={key} className="flex min-h-11 items-center gap-2 text-sm text-[#244534]"><input type="checkbox" name={key} className="size-5 accent-[#236146]" defaultChecked={!!value[key as keyof typeof smsOptions]}/> {label}</label>)}
   </fieldset>
  </>}
  <div><button disabled={busy} type="submit" className={action}>{busy?"Saving…":"Save alert preferences"}</button></div>
  <Failure text={error}/>{message&&<p role="status" className="text-sm text-[#246142]">{message}</p>}
 </form>;
}

function TrackingAlerts({deviceId}:{deviceId:string}){
 const data=useRead<Page<Alert>>(deviceId,"/alerts?limit=15",15000);
 const [pending,setPending]=useState<number>();
 const [failure,setFailure]=useState("");
 const [read,setRead]=useState<number[]>([]);
 const lock=useRef(false);
 async function mark(id:number){
  if(lock.current)return;
  lock.current=true;setPending(id);setFailure("");
  try{
   await live(pathFor(deviceId,"/alerts/"+encodeURIComponent(id)),{method:"PATCH",data:{read:true}});
   setRead(old=>[...old,id]);data.reload();
  }catch(e){setFailure(errorText(e))}finally{lock.current=false;setPending(undefined)}
 }
 if(!data.value)return <Wait error={data.error} reload={data.reload}/>;
 if(!data.value.items.length)return <Empty>No tracking alerts have been recorded.</Empty>;
 return <div className="space-y-2"><Failure text={failure}/><ul className="divide-y divide-[#dfebe2]">{data.value.items.map(a=><li className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" key={a.id}>
  <div><p className="font-medium text-[#183929]">{knownLabel(a.kind)}</p><time className="text-[#4d675a]" dateTime={a.created_at}>{stamp(a.created_at)}</time></div>
  {a.read_at||read.includes(a.id)?<span className="text-[#4d675a]">Read</span>:<button className={secondary} type="button" disabled={!!pending} onClick={()=>void mark(a.id)}>{pending===a.id?"Saving…":"Mark as read"}</button>}
 </li>)}</ul></div>;
}

function SmsHistory({deviceId}:{deviceId:string}){
 const data=useRead<Page<Delivery>>(deviceId,"/sms-deliveries?limit=15",15000);
 if(!data.value)return <Wait error={data.error} reload={data.reload}/>;
 if(!data.value.items.length)return <Empty>No collar SMS events have been reported.</Empty>;
 return <div className="space-y-2"><p className="text-sm text-[#4d675a]">Submitted means the modem accepted the message. Only a delivery report counts as delivered.</p>
  <ul className="divide-y divide-[#dfebe2]">{data.value.items.map(row=><li className="flex flex-wrap justify-between gap-2 py-2 text-sm" key={row.id}><div><p className="font-medium text-[#183929]">{knownLabel(row.event_type)}</p><time className="text-[#4d675a]" dateTime={row.last_reported_at}>{stamp(row.last_reported_at)}</time>{row.recipient_last_four&&<span> · ending {row.recipient_last_four}</span>}</div><span className="font-medium text-[#24563f]">{knownLabel(row.status)}</span></li>)}</ul>
 </div>;
}
