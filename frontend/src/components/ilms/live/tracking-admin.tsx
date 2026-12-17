"use client";
import { useEffect,useState,type FormEvent } from "react";
import { KeyRound,Radio,ShieldCheck } from "lucide-react";
import { live } from "@/lib/ilms-live-client";
import { Select } from "@/components/ilms/select";
import { action,card,dismiss,Empty,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { capabilities,type Device,type Farm,type Officer,type Page,endpoint,errorText,farmPath,pathFor } from "./tracking-types";

type Issued={id:string;ingest_token:string};
export function TrackerAdmin({farm,devices,reload}:{farm:Farm;devices:Device[];reload:()=>void}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [credential,setCredential]=useState<Issued>();
 const [selected,setSelected]=useState("");
 const [target,setTarget]=useState("");
 const [officers,setOfficers]=useState<Officer[]>([]);
 const [accessAfter,setAccessAfter]=useState<string|null>(null);
 const [grantVersion,setGrantVersion]=useState(0);
 const [ready,setReady]=useState(false);
 const [showProvision,setShowProvision]=useState(false);
 useEffect(()=>{
  if(!farm.may_manage_grants)return;
  let active=true;setReady(false);
  void live<Page<Officer>>(farmPath(farm.id,"/security-grants?limit=100")).then(r=>{if(active){setOfficers(r.items);setAccessAfter(r.next_after);}}).catch(e=>{if(active)setError(errorText(e))}).finally(()=>{if(active)setReady(true)});
  return()=>{active=false}
 },[farm.id,farm.may_manage_grants,grantVersion]);
 const device=devices.find(d=>d.id===selected);
 const officer=officers.find(o=>o.officer_id===target);
 async function send(fn:()=>Promise<void>){
  if(busy)return;
  setBusy(true);setError("");setNotice("");
  try{await fn();setNotice("Saved.");}
  catch(e){setError(errorText(e))}
  finally{setBusy(false)}
 }
 function provision(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const form=e.currentTarget,d=new FormData(form),enabled=d.getAll("capability").map(String);
  if(!enabled.length){setError("Choose at least one capability confirmed for this device.");return;}
  void send(async()=>{
   const result=await live<Issued>(endpoint("/devices"),{method:"POST",data:{farm_id:farm.id,serial:d.get("serial"),capabilities:enabled,stale_after_seconds:d.get("stale")?Number(d.get("stale")):null}});
   setCredential({id:result.id,ingest_token:result.ingest_token});setSelected(result.id);setShowProvision(false);reload();
  });
 }
 function changeStatus(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!device)return;const data=new FormData(e.currentTarget),status=String(data.get("status"));
  if(!status)return;
  if(status==="revoked"&&!data.has("confirmed")){setError("Acknowledge that revocation cannot be undone.");return;}
  void send(async()=>{await live(pathFor(device.id,"/status"),{method:"PUT",data:{status}});if(status==="revoked")setCredential(c=>c?.id===device.id?undefined:c);reload();});
 }
 function grant(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!officer)return;const data=new FormData(e.currentTarget);
  void send(async()=>{await live(farmPath(farm.id,"/security-grants"),{method:"PUT",data:{officer_id:officer.officer_id,precise:data.has("precise")}});setGrantVersion(v=>v+1);});
 }
 return <div className="grid gap-4">
  <section className={card}>
   <Header title="Tracker inventory" detail="Provision real devices or approved gateways only. Capabilities must match the tracker documentation."/>
   <div className="flex flex-wrap gap-2"><button type="button" className={action} aria-expanded={showProvision} onClick={()=>setShowProvision(s=>!s)}><Radio size={17}/> {showProvision?"Close provisioning":"Provision device"}</button></div>
   {showProvision&&<form onSubmit={provision} className={grid+" mt-4 rounded-xl bg-[#f3f7f3] p-4"}>
    <Field label="Vendor serial"><input name="serial" required maxLength={120} className={field}/></Field>
    <Field label="Stale after seconds (optional)"><input type="number" name="stale" min={1} max={2592000} step={1} className={field}/></Field>
    <p className="text-xs text-[#4a6758] sm:col-span-2">Set a freshness threshold only if this device’s reporting behavior is known. Blank means freshness may be unknown.</p>
    <fieldset className="grid gap-2 sm:col-span-2"><legend className="mb-2 font-semibold">Confirmed device capabilities</legend><div className={grid}>{Object.entries(capabilities).map(([key,label])=><label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" name="capability" value={key}/> {label}</label>)}</div></fieldset>
    <div className="sm:col-span-2"><button type="submit" className={action} disabled={busy}>Register tracker</button></div>
   </form>}
   {devices.length>0?<div className="mt-4 grid gap-3"><Select label="Select a tracker to manage" value={selected} onValueChange={setSelected} options={devices.map(d=>({value:d.id,label:d.serial+" · "+d.status}))}/>
    {device&&<div className="grid gap-3">
     <p className="text-sm text-[#50695c]">{device.capabilities.map(c=>capabilities[c]??c).join(", ")}. Current status: <strong>{device.status}</strong>.</p>
     {device.status!=="revoked"&&<>
      <form onSubmit={changeStatus} className="grid gap-3" key={device.id+device.status}>
       <Select label="New tracker status" name="status" required options={[{value:"active",label:"Activate"},{value:"suspended",label:"Suspend"},{value:"revoked",label:"Permanently revoke"}].filter(o=>o.value!==device.status)}/>
       <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmed"/> If revoking, I understand the device credential is permanently disabled.</label>
       <div><button type="submit" className={action} disabled={busy}>Save tracker status</button></div>
      </form>
      <details className="rounded-lg border border-[#e0e9e2] p-3">
       <summary className="cursor-pointer text-sm font-semibold text-[#205840]">Rotate ingest credential</summary>
       <p className="my-2 text-sm text-[#50695c]">The previous credential stops working immediately. Update the approved device or gateway after rotation.</p>
       <button type="button" className={secondary} onClick={()=>void send(async()=>setCredential(await live<Issued>(pathFor(device.id,"/credential"),{method:"POST"})))} disabled={busy}><KeyRound size={16}/> Rotate credential</button>
      </details></>}
    </div>}
   </div>:<div className="mt-4"><Empty>No devices are registered to this farm.</Empty></div>}
   {credential&&<div className="mt-4 grid gap-2 rounded-xl border border-[#c7dec9] bg-[#ecf6ef] p-4">
    <p className="font-semibold">One-time device credential</p><p className="text-sm text-[#4f6256]">Store securely and pass only to the approved device integrator. It cannot be retrieved again.</p>
    <p className="break-all text-xs">Device ID: {credential.id}</p><code className="select-all break-all rounded bg-white p-2">{credential.ingest_token}</code>
    <div><button type="button" className={secondary} onClick={()=>setCredential(undefined)}>Hide credential</button></div>
   </div>}
  </section>
  {farm.may_manage_grants&&<section className={card}>
   <Header title="Livestock security access" detail="A case assignment does not grant exact positions. Enable precise location access separately and only when necessary."/>
   {!ready&&<p role="status">Loading eligible security officers…</p>}
   {ready&&!officers.length&&<Empty>No active security officers are eligible for this district.</Empty>}
   {officers.length>0&&<form onSubmit={grant} className="grid gap-3">
    <Select label="Security officer" value={target} onValueChange={setTarget} options={officers.map(o=>({value:o.officer_id,label:o.name+(o.assigned?" · assigned":"")}))}/>
    {officer&&<div className="grid gap-2">
      <label key={officer.officer_id+officer.precise} className="flex items-center gap-2 text-sm"><input type="checkbox" name="precise" defaultChecked={officer.precise}/> Permit precise tracker locations</label>
      <div className="flex flex-wrap gap-2"><button type="submit" className={action} disabled={busy}><ShieldCheck size={16}/> {officer.assigned?"Update assignment":"Grant case access"}</button>
       {officer.assigned&&<button type="button" className={dismiss} disabled={busy} onClick={()=>void send(async()=>{await live(farmPath(farm.id,"/security-grants/"+officer.officer_id),{method:"DELETE"});setGrantVersion(v=>v+1)})}>Revoke access</button>}</div>
    </div>}
   </form>}
   {accessAfter&&<button type="button" className={secondary+" mt-2"} onClick={()=>void send(async()=>{const r=await live<Page<Officer>>(farmPath(farm.id,"/security-grants?limit=100&after="+accessAfter));setOfficers(o=>[...o,...r.items]);setAccessAfter(r.next_after);})} disabled={busy}>Load more officers</button>}
  </section>}
  <Failure text={error}/>{notice&&<p role="status" className="text-sm text-[#24563f]">{notice}</p>}
 </div>
}
