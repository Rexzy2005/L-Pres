"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowUpRight, Battery, ChevronDown, CircleHelp, MapPin, Minus, Plus, Radio, Shield, Signal, X } from "lucide-react";
import {
  isReportedMissing, locationHistory, type TrackingAction, type TrackingAnimal,
  type TrackingDevice, type TrackingIncident, type TrackingPreferences
} from "./tracking-domain";

type TrackingView = {
  user: { id: string; role: string };
  animals: TrackingAnimal[];
  trackingAnimals?: TrackingAnimal[];
  devices: TrackingDevice[];
  incidents: TrackingIncident[];
  trackingPreferences?: TrackingPreferences;
};
type Action = (name: TrackingAction, input: Record<string, string>) => Promise<void> | void;
type FormName = "connect" | "missing" | "detach" | "reassign" | "preferences" | "resolve";

const card = "rounded-xl border border-slate-200 bg-white p-4 sm:p-6";
const muted = "text-sm leading-6 text-slate-600";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:opacity-50";
const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:opacity-50";
const humanTime = (at: string) => new Intl.DateTimeFormat("en-NG", {dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(new Date(at)) + " WAT";

function SectionTitle({children}:{children: ReactNode}) {
  return <h2 className="text-base font-semibold text-slate-900">{children}</h2>;
}

function TrackingMap({points}:{points:ReturnType<typeof locationHistory>}) {
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState("");
  const grid = useId();
  const latest = points[0];
  if (!latest) return null;
  const key = (point: (typeof points)[number]) => point.id ?? point.at + String(point.latitude) + String(point.longitude);
  const chosen = points.find(p => key(p) === selected) ?? latest;
  const latitudes = points.map(p=>p.latitude), longitudes = points.map(p=>p.longitude);
  const midLat = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
  const midLng = (Math.min(...longitudes) + Math.max(...longitudes)) / 2;
  const lngScale = Math.max(0.0001, Math.abs(Math.cos(midLat * Math.PI / 180)));
  const span = Math.max(0.001, Math.max(...latitudes) - Math.min(...latitudes), (Math.max(...longitudes) - Math.min(...longitudes)) * lngScale);
  const x = (p:(typeof points)[number])=>220 + (p.longitude-midLng)*lngScale*250/span;
  const y = (p:(typeof points)[number])=>130 - (p.latitude-midLat)*190/span;
  const w = 440/zoom, h=260/zoom;
  const mapFocus=zoom===1?{x:220,y:130}:{x:x(chosen),y:y(chosen)};
  const chronological = points.slice().reverse();
  return <div>
    <div className="relative mb-3 overflow-hidden rounded-xl border border-emerald-200 bg-emerald-50">
      <svg viewBox={[(mapFocus.x-w/2),(mapFocus.y-h/2),w,h].join(" ")} className="block aspect-[22/13] w-full" role="group" aria-label="Private map of recorded location points, north at top">
        <defs><pattern id={grid} width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#c1dbcf" strokeWidth="1"/></pattern></defs>
        <rect x="-440" y="-260" width="1320" height="780" fill={"url(#"+grid+")"}/>
        <polyline points={chronological.map(p=>x(p)+","+y(p)).join(" ")} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>
        {chronological.map(p=><circle key={key(p)} cx={x(p)} cy={y(p)} r={(p===chosen ? 9 : 6)/zoom}
          role="button" tabIndex={0} aria-label={"View location recorded "+humanTime(p.at)}
          onClick={()=>setSelected(key(p))} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setSelected(key(p));}}}
          fill={p===chosen ? "#115e59" : "#ffffff"} stroke="#115e59" strokeWidth="2" vectorEffect="non-scaling-stroke"
          className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-900"/>)}
      </svg>
      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1 rounded-md bg-white/95 px-2 py-1 text-xs font-semibold text-slate-700"><ArrowUpRight size={14} className="-rotate-45"/> North</div>
      <div className="absolute right-2 top-2 flex gap-2">
        <button type="button" className={secondary} aria-label="Zoom in" disabled={zoom>=3} onClick={()=>setZoom(Math.min(3,zoom+0.5))}><Plus size={17}/></button>
        <button type="button" className={secondary} aria-label="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(Math.max(1,zoom-0.5))}><Minus size={17}/></button>
      </div>
    </div>
    <p className={muted}>Recorded on <time dateTime={chosen.at}>{humanTime(chosen.at)}</time> · {chosen.latitude.toFixed(5)}, {chosen.longitude.toFixed(5)}</p>
    <p className="mt-1 text-xs text-slate-600">The path connects recorded positions. It does not show the route taken between them.</p>
    <details className="mt-4 group">
      <summary className="flex cursor-pointer list-none items-center justify-between rounded-lg bg-slate-50 p-3 text-sm font-semibold text-slate-800">Location history <ChevronDown size={16} className="group-open:rotate-180"/></summary>
      <ol className="mt-2 divide-y divide-slate-100">{points.slice(0,30).map(p=><li key={key(p)}><button type="button" onClick={()=>setSelected(key(p))} aria-pressed={p===chosen} className="block w-full rounded-md px-2 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 aria-pressed:bg-teal-50"><time dateTime={p.at}>{humanTime(p.at)}</time> <span className="text-slate-500">{p===latest?"· Last known":""}</span></button></li>)}</ol>
    </details>
  </div>;
}

export function TrackingWorkspace({data,onAction}:{data:TrackingView;onAction:Action}) {
  const [picked, setPicked] = useState("");
  const [modal, setModal] = useState<{name:FormName;id?:string}|null>(null);
  const [formAnimal, setFormAnimal] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [incidentFilter, setIncidentFilter] = useState<"Open"|"All">("Open");
  const heading = useId();
  const isOwner = data.user.role === "farmer";
  const isSecurity = data.user.role === "security";
  if (!isOwner && !isSecurity && data.user.role !== "extension") return null;
  const animals = data.trackingAnimals ?? data.animals;
  const devices = data.devices;
  const active = devices.filter(x=>!x.detachedAt);
  const current = devices.find(x=>x.id===picked) ?? active[0] ?? devices[0];
  const points = current?.capabilities?.coordinates ? locationHistory(current.points) : [];
  const selectedName = animals.find(x=>x.id===current?.animal)?.name;
  const incidentCount = data.incidents.filter(x=>x.state==="Open").length;
  const ownAnimals = animals.filter(x=>x.owner===data.user.id&&x.state==="active");
  const pairable = ownAnimals.filter(x=>x.tag&&!active.some(device=>device.animal===x.id));
  const reportable = ownAnimals.filter(x=>(x.tag||x.untagged>0)&&!isReportedMissing(data,x.id));
  const animalForForm = (modal?.name==="missing"?reportable:pairable).find(x=>x.id===formAnimal);
  const pref = data.trackingPreferences ?? { incidentNotifications: true, deviceNotifications: true };
  function open(name:FormName,id?:string) {setError("");setNotice("");setFormAnimal("");setModal({name,id});}
  function close() { if(!waiting){setError("");setModal(null);} }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!modal||waiting)return;
    const fields = new FormData(event.currentTarget);
    const values: Record<string,string>={};
    fields.forEach((v,k)=> {if(typeof v==="string") values[k]=v;});
    if(modal.id) values.id=modal.id;
    const operation = {connect:"pair",missing:"missing",detach:"detach-tracker",reassign:"reassign-tracker",preferences:"tracking-preferences",resolve:"recover"} as const;
    const success = {connect:"Tracker connected. Awaiting first update.",missing:"Security incident reported.",detach:"Device association removed. Location history was retained.",reassign:"Tracker reassigned. Its previous location history remains with the previous animal.",preferences:"Tracking settings saved.",resolve:"Incident marked resolved."};
    try {
      setWaiting(true);setError("");
      await onAction(operation[modal.name],values);
      setNotice(success[modal.name]);setModal(null);
    } catch(err) {setError(err instanceof Error ? err.message : "Could not save your changes.");}
    finally {setWaiting(false);}
  }
  const status = !current ? "" : current.detachedAt ? "Association ended" :
    current.connection==="offline" ? "Device offline" : current.connection==="reporting" && points.length ? "Reporting" :
    points.length ? "Connection unknown" : "Awaiting first update";
  const titles = {connect:"Connect a tracking device",missing:"Report missing livestock",detach:"Remove device association",reassign:"Reassign tracking device",preferences:"Tracking settings",resolve:"Resolve security incident"};
  return <section className="min-w-0 space-y-5" aria-labelledby={heading}>
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 text-sm font-semibold text-teal-800">Livestock security</p><h1 id={heading} className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">{isOwner?"Tracking":"Livestock security incidents"}</h1><p className={"mt-2 "+muted}>{isOwner?"Manage devices, review last known locations and report missing animals.":"Review security incidents assigned to your account."}</p></div>
      {isOwner && <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>open("missing")} className={secondary}><AlertTriangle size={17}/> Report missing</button><button type="button" onClick={()=>open("connect")} className={primary}><Plus size={17}/> Connect device</button></div>}
    </header>
    {notice&&<p className="rounded-lg bg-teal-50 px-4 py-3 text-sm text-teal-900" role="status">{notice}</p>}
    {(isOwner||isSecurity) && <div className="grid gap-3 sm:grid-cols-3">
      {[{label:"Active associations",value:active.length,Icon:Radio},{label:"Reporting devices",value:active.filter(x=>x.connection==="reporting").length,Icon:Signal},{label:"Open incidents",value:incidentCount,Icon:Shield}].map(({label,value,Icon})=><div key={label} className={card}><div className="flex items-center gap-2 text-sm text-slate-600"><Icon size={17}/>{label}</div><p className="mt-3 text-2xl font-semibold text-slate-900">{value}</p></div>)}
    </div>}
    {(isOwner||devices.length>0) && <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
      <section className={card}><div className="flex items-center justify-between gap-2"><SectionTitle>Tracking devices</SectionTitle>{isOwner&&<button type="button" onClick={()=>open("preferences")} className="rounded-md px-2 py-1 text-sm font-semibold text-teal-800 hover:bg-teal-50">Settings</button>}</div>
        {devices.length===0?<p className={"mt-3 "+muted}>No devices connected. Connect a tracker to monitor an individually tagged animal.</p>:<ul className="mt-3 space-y-2">{devices.map(device=><li key={device.id}><button type="button" onClick={()=>setPicked(device.id)} aria-pressed={current?.id===device.id} className="flex w-full items-center gap-3 rounded-lg bg-slate-50 px-3 py-3 text-left hover:bg-emerald-50 aria-pressed:bg-emerald-100">
          <Radio size={18} className="shrink-0 text-teal-800"/><span className="min-w-0"><span className="block break-words text-sm font-semibold text-slate-950">{animals.find(x=>x.id===device.animal)?.name ?? "Assigned livestock"}</span><span className="block break-words text-xs text-slate-600">{device.serial}{device.detachedAt?" · Previous association":""}</span></span>
        </button></li>)}</ul>}
      </section>
      <section className={card}>
        <SectionTitle>{selectedName ?? "Device details"}</SectionTitle>
        {current ? <><dl className="mb-4 mt-3 grid grid-cols-2 gap-3 text-sm text-slate-800">
          <div><dt className="flex items-center gap-1 text-xs text-slate-600"><Signal size={14}/> Connectivity</dt><dd className="mt-1 font-medium">{status}</dd></div>
          <div><dt className="flex items-center gap-1 text-xs text-slate-600"><MapPin size={14}/> Last known location</dt><dd className="mt-1 font-medium">{points[0] ? <time dateTime={points[0].at}>{humanTime(points[0].at)}</time> : "Unavailable"}</dd></div>
          {current.capabilities?.battery && <div><dt className="flex items-center gap-1 text-xs text-slate-600"><Battery size={14}/> Battery</dt><dd className="mt-1 font-medium">{typeof current.battery==="number" && current.battery>=0 && current.battery<=100 ? current.battery+"%" : "Unavailable"}</dd></div>}
          {current.capabilities && <div><dt className="text-xs text-slate-600">Monitoring capabilities</dt><dd className="mt-1 font-medium">{current.capabilities.coordinates?"GPS location":current.capabilities.siteEvents?"Monitored site events":"Unavailable"}</dd></div>}
        </dl>
          {points.length>0 ? <><p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-950">{current.connection==="offline"?"Device offline. This is the last reported position, not the animal’s current location.":"This map shows reported positions, not a confirmed current location."}</p><TrackingMap key={current.id} points={points}/></>:
            <p className={"rounded-lg bg-slate-50 px-3 py-3 "+muted}>{current.capabilities?.coordinates ? "Location unavailable. The map will appear after a valid location update." : "This device has no reported GPS location capability."}</p>}
          {isOwner&&!current.detachedAt&&<div className="mt-4 flex flex-wrap gap-2"><button type="button" className={secondary} onClick={()=>open("reassign",current.id)}>Reassign device</button><button type="button" className={secondary} onClick={()=>open("detach",current.id)}>Remove association</button></div>}</>:
          <p className={"mt-3 "+muted}><CircleHelp size={16} className="mr-1 inline"/>Select a connected device to see its status and reported activity.</p>}
      </section>
    </div>}
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2"><SectionTitle>Security incidents</SectionTitle><div className="flex gap-1">{(["Open","All"] as const).map(status=><button type="button" key={status} className="min-h-10 rounded-md px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 aria-pressed:bg-teal-100" aria-pressed={incidentFilter===status} onClick={()=>setIncidentFilter(status)}>{status==="All"?"All incidents":"Open"}</button>)}</div></div>
      {data.incidents.filter(x=>incidentFilter==="All"||x.state==="Open").length===0?
        <p className={"mt-3 "+muted}>{incidentFilter==="Open"?"No open security incidents.":"No security incidents recorded."}</p>:
        <ul className="mt-3 divide-y divide-slate-100">{data.incidents.filter(x=>incidentFilter==="All"||x.state==="Open").map(incident=><li key={incident.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
          <div className="min-w-0"><p className="break-words text-sm font-semibold text-slate-900">{incident.reason} · {animals.find(x=>x.id===incident.animal)?.name??"Assigned livestock"}</p>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-600"><time dateTime={incident.at}>{humanTime(incident.at)}</time><span>{incident.state==="Open"?"Open":"Resolved"}</span>{incident.quantity&&<span>{incident.quantity} affected</span>}</div>
          {incident.details&&<p className={"mt-2 break-words "+muted}>{incident.details}</p>}
          {incident.resolvedAt&&<p className="mt-1 text-xs text-slate-600">Resolved {humanTime(incident.resolvedAt)}</p>}</div>
          {incident.state==="Open"&&(isOwner||isSecurity)&&<button type="button" className={secondary} onClick={()=>open("resolve",incident.id)}>Resolve</button>}
        </li>)}</ul>}
    </section>
    {modal&&<div className={card} role="region" aria-label={titles[modal.name]}>
      <div className="mb-3 flex items-center justify-between gap-2"><SectionTitle>{titles[modal.name]}</SectionTitle><button type="button" onClick={close} aria-label="Close form" className={secondary}><X size={16}/></button></div>
      <form className="space-y-3" onSubmit={submit}>
        {modal.name==="connect"&&<label className="block text-sm font-medium text-slate-800">Device activation code <input autoFocus required name="activation" autoComplete="off" maxLength={32} className={input}/><span className={muted}>Enter the activation code supplied with your assigned device. A serial number alone cannot activate a device.</span></label>}
        {(["connect","missing","reassign"] as FormName[]).includes(modal.name)&&<>
          <label className="block text-sm font-medium text-slate-800">Animal or group<select required name="animal" value={formAnimal} onChange={e=>setFormAnimal(e.currentTarget.value)} className={input}><option value="">Choose {modal.name==="missing"?"livestock":"a tagged animal"}</option>
          {(modal.name==="missing"?reportable:pairable).map(animal=><option key={animal.id} value={animal.id}>{animal.name}{animal.tag?" · "+animal.tag:""}</option>)}</select></label>
          {(modal.name==="missing"?reportable:pairable).length===0&&<p className={muted}>No eligible livestock. Check your livestock records and existing associations.</p>}</>}
        {modal.name==="missing"&&<>
          {animalForForm&&!animalForForm.tag&&<label className="block text-sm font-medium text-slate-800">Quantity affected <input type="number" required name="quantity" min={1} max={animalForForm.untagged} step={1} className={input}/></label>}
          <label className="block text-sm font-medium text-slate-800">Reason<select name="kind" className={input}><option value="missing">Missing livestock</option><option value="suspected-theft">Suspected theft</option></select></label>
          <label className="block text-sm font-medium text-slate-800">Last known details <textarea required name="details" rows={3} maxLength={500} className={input}/></label>
          <p className={muted}>This creates a security incident. It does not mark livestock as deceased or confirm theft.</p>
        </>}
        {modal.name==="detach"&&<p className={muted}>This ends the association without deleting its history or incidents.</p>}
        {modal.name==="reassign"&&<p className={muted}>Past locations stay with the previous animal.</p>}
        {modal.name==="resolve"&&<p className={muted}>Confirm the follow-up is complete. This does not automatically make livestock available for new market requests.</p>}
        {modal.name==="preferences"&&<div className="space-y-2"><label className="flex gap-2 text-sm text-slate-800"><input type="checkbox" name="incidentNotifications" value="true" defaultChecked={pref.incidentNotifications}/> Incident updates</label><label className="flex gap-2 text-sm text-slate-800"><input type="checkbox" name="deviceNotifications" value="true" defaultChecked={pref.deviceNotifications}/> Supported device status updates</label></div>}
        {error&&<p className="text-sm text-red-800" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-2"><button className={primary} type="submit" disabled={waiting}>{waiting?"Saving…":modal.name==="missing"?"Submit report":modal.name==="connect"?"Connect device":"Confirm"}</button><button type="button" className={secondary} onClick={close} disabled={waiting}>Cancel</button></div>
      </form>
    </div>}
  </section>;
}
