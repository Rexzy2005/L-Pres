"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { kinds, population, speciesList, type Input, type View } from "@/lib/ilms/domain";
import {
  accountTotals, activities, formatNaira, livestockCount, livestockDetails, localToday, productionOptions, stockRows,
} from "@/lib/ilms/livestock";

type Section = "livestock" | "records" | "finance" | "reports";
type Props = { data: View; run: (action: string, input: Input) => unknown | Promise<unknown>; section: Section };
const surface = "rounded-xl border border-stone-200 bg-white p-4 shadow-sm sm:p-6";
const field = "min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-950";
const actionClass = "inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800 disabled:opacity-50";
const secondary = "inline-flex min-h-11 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-900 hover:bg-stone-50";
const recordAnimalKinds = ["Feeding","Livestock purchase","Livestock sale","Vaccination","Illness","Treatment","Breeding","Birth","Production","Weight","Death","Group movement","Inventory correction"];
const moneyKinds = ["Feed purchase","Expense","Income","Livestock purchase","Livestock sale","Vaccination","Treatment"];
const feedKinds = ["Feeding","Feed purchase","Feed stock opening","Feed stock loss"];

function Field({label, children}: { label:string; children:ReactNode }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-medium text-stone-800"><span>{label}</span>{children}</label>;
}
function Empty({children}:{children:ReactNode}) {
  return <p className="rounded-lg bg-stone-50 p-4 text-sm text-stone-600">{children}</p>;
}
function csv(name:string, rows:(string|number)[][]) {
  const body=rows.map(r=>r.map(v=>{
    const str=String(v);
    const safe=typeof v==="string"&&/^[=+\-@\t\r]/.test(str)?"'"+str:str;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(",")).join("\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF",body],{type:"text/csv;charset=utf-8"}));
  const anchor=document.createElement("a");anchor.href=url;anchor.download=name;anchor.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
function friendlyDate(value:string) {
  const d=new Date(value.length===10?value+"T12:00:00":value);
  return Number.isNaN(d.getTime())?value:new Intl.DateTimeFormat("en-NG",{dateStyle:"medium"}).format(d);
}
function AnimalOptions({data, groups=false}:{data:View;groups?:boolean}) {
  return <>{data.animals.filter(a=>a.owner===data.user.id&&a.state==="active"&&(!groups||!a.tag)).map(a=><option key={a.id} value={a.id}>{a.name} · {a.species}{a.tag?" · "+a.tag:" (group)"}</option>)}</>;
}
export function LivestockPanel({data,run,section}:Props) {
  const canWrite=data.user.role==="farmer";
  const [activeForm,setActiveForm]=useState<"animal"|"record"|"correction"|null>(null);
  const [selection,setSelection]=useState("");
  const [scope,setScope]=useState("");
  const [query,setQuery]=useState("");
  const [species,setSpecies]=useState("");
  const [status,setStatus]=useState("");
  const [groupFilter,setGroupFilter]=useState("");
  const [trackingFilter,setTrackingFilter]=useState("");
  const [kind,setKind]=useState("");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [limit,setLimit]=useState(12);
  const d=livestockDetails(data);
  const animals=data.animals.filter(a=>a.owner===data.user.id);
  const filterNeedle=query.trim().toLowerCase();
  const filteredAnimals=animals.filter(a=>
    (!species||a.species===species)&&(!status||a.state===status)&&(!groupFilter||a.group===groupFilter||a.id===groupFilter)&&
    (!trackingFilter||(trackingFilter==="paired")===data.devices.some(x=>x.animal===a.id))&&
    [a.name,a.tag,a.id,d.animals[a.id]?.breed,d.animals[a.id]?.otherSpecies].join(" ").toLowerCase().includes(filterNeedle));
  const filteredRecords=data.records.filter(r=>{
    const m=d.records[r.id];
    const when=m?.effective??r.at.slice(0,10);
    const subject=data.animals.find(a=>a.id===r.animal);
    const correction=m?.corrections?.at(-1);
    return (!from||when>=from)&&(!to||when<=to)&&(!species||(m?.species??subject?.species)===species)&&(!kind||(m?.activity??r.kind)===kind)&&
      (!groupFilter||r.animal===groupFilter||subject?.group===groupFilter)&&
      [m?.activity??r.kind,correction?.note??r.note,subject?.name,subject?.tag].join(" ").toLowerCase().includes(filterNeedle);
  });
  const selected=animals.find(a=>a.id===selection);
  const chosenRecord=data.records.find(r=>r.id===selection);
  const totals=accountTotals(filteredRecords,d);
  const primary=section==="livestock"?"My livestock":section==="records"?"Farm records":section==="finance"?"Farm finances":"Farm reports";
  const startRecord=(id="")=>{setScope(id);setActiveForm("record")};
  const download=()=>csv("ILMS-farm-records.csv",[["Activity date","Recorded at","Activity","Subject","Quantity","Unit","Notes","Currency","Transaction value","Exchanged amount","Outstanding amount"],
    ...filteredRecords.map(r=>{
      const m=d.records[r.id];const money=m?.money;
      return [m?.effective??r.at.slice(0,10),r.at,m?.activity??r.kind,data.animals.find(a=>a.id===r.animal)?.name??"Farm",r.quantity,m?.unit??"",m?.corrections?.at(-1)?.note??r.note,money?.currency??"",money?money.total/100:"",money?money.paid/100:"",money?(money.total-money.paid)/100:""];
    })]);
  return <section className="grid min-w-0 gap-5 text-stone-950" aria-labelledby="livestock-section-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="livestock-section-title" className="text-2xl font-semibold tracking-tight">{primary}</h2>
        <p className="mt-1 text-sm text-stone-600">{section==="livestock"?"Register animals, manage groups and keep their history.":section==="records"?"What happened on your farm, all in one place.":section==="finance"?"Money received and paid from your farm records.":"Review and export the records your farm has entered."}</p></div>
      {canWrite&&section==="livestock"&&<button className={actionClass} type="button" onClick={()=>{setScope("");setActiveForm("animal")}}>Add livestock</button>}
      {canWrite&&section==="records"&&<button className={actionClass} type="button" onClick={()=>startRecord()}>Add record</button>}
      {section==="reports"&&<button className={actionClass} type="button" onClick={download}>Export CSV</button>}
    </div>
    {activeForm==="animal"&&<AnimalForm data={data} scope={scope} run={run} close={()=>setActiveForm(null)} />}
    {activeForm==="record"&&<RecordForm data={data} scope={scope} run={run} close={()=>setActiveForm(null)} />}
    {activeForm==="correction"&&chosenRecord&&<Operation run={run} action="livestock:correct-note" close={()=>setActiveForm(null)} title="Add a record correction">
      <input type="hidden" name="id" value={chosenRecord.id}/>
      <p className="col-span-full text-sm text-stone-600">The original record stays visible in history. Corrections here change the displayed note, not money or stock balances.</p>
      <Field label="Corrected note"><textarea name="note" className={field} required maxLength={500}/></Field>
      <Field label="Reason for correction"><input name="reason" className={field} required maxLength={500}/></Field>
    </Operation>}
    {section==="livestock"&&<div className="flex flex-wrap items-center gap-2" aria-label="Registered livestock by species">
      <button type="button" onClick={()=>setSpecies("")} aria-pressed={!species} className={secondary}>All animals · {population(animals)}</button>
      {speciesList.filter(s=>animals.some(a=>a.species===s)).map(s=><button key={s} type="button" onClick={()=>setSpecies(s)} aria-pressed={species===s} className={secondary}>{s} · {population(animals.filter(a=>a.species===s))}</button>)}
    </div>}
    {selected&&section==="livestock"&&<div className={surface}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-stone-600">{selected.species} · {selected.tag?"Individual animal":"Group"}</p><h3 className="text-xl font-semibold">{selected.name}</h3></div>
        <button className={secondary} onClick={()=>setSelection("")} type="button">Close details</button>
      </div>
      {d.animals[selected.id]?.photo&&<img src={d.animals[selected.id].photo} alt={selected.name} className="mt-4 h-40 w-full max-w-sm rounded-lg object-cover" />}
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div><dt className="text-stone-600">Farm</dt><dd>{data.user.farm}</dd></div>
        <div><dt className="text-stone-600">Record ID</dt><dd className="break-all">ILMS-{selected.id}</dd></div>
        <div><dt className="text-stone-600">Status</dt><dd className="capitalize">{d.animals[selected.id]?.lifecycle??selected.state}{data.incidents.some(x=>x.animal===selected.id&&x.state==="Open")?" · Missing":""}</dd></div>
        {selected.tag?<><div><dt className="text-stone-600">Identification</dt><dd>{d.animals[selected.id]?.externalTag??selected.tag}</dd></div><div><dt className="text-stone-600">Group</dt><dd>{animals.find(x=>x.id===selected.group)?.name??"None"}</dd></div><div><dt className="text-stone-600">Tracking device</dt><dd>{data.devices.find(x=>x.animal===selected.id)?.serial??"Not paired"}</dd></div></>:<><div><dt className="text-stone-600">Active population</dt><dd>{livestockCount(selected,animals)} head</dd></div><div><dt className="text-stone-600">Unidentified</dt><dd>{selected.untagged} head</dd></div><div><dt className="text-stone-600">Individually identified</dt><dd>{animals.filter(x=>x.group===selected.id&&x.state==="active").map(a=>a.name).join(", ")||"None yet"}</dd></div></>}
        {d.animals[selected.id]?.breed&&<div><dt className="text-stone-600">Breed</dt><dd>{d.animals[selected.id].breed}</dd></div>}
        {d.animals[selected.id]?.sex&&<div><dt className="text-stone-600">Sex</dt><dd>{d.animals[selected.id].sex}</dd></div>}
        {d.animals[selected.id]?.weight&&<div><dt className="text-stone-600">Weight at registration</dt><dd>{d.animals[selected.id].weight} kg</dd></div>}
      </dl>
      {canWrite&&selected.state==="active"&&<div className="my-4 flex flex-wrap gap-2"><button className={actionClass} type="button" onClick={()=>startRecord(selected.id)}>Add activity</button>{!selected.tag&&selected.untagged>0&&<button className={secondary} type="button" onClick={()=>{setScope(selected.id);setActiveForm("animal")}}>Identify group member</button>}</div>}
      <h4 className="mt-5 font-semibold">Activity history</h4>
      <ul className="mt-3 grid gap-2 text-sm">{data.records.filter(r=>r.animal===selected.id||animals.some(a=>a.id===r.animal&&a.group===selected.id)).slice(0,12).map(r=><li key={r.id} className="rounded-lg bg-stone-50 p-3">{d.records[r.id]?.activity??r.kind} · {friendlyDate(d.records[r.id]?.effective??r.at)}{r.note?" · "+r.note:""}</li>)}</ul>
      {!data.records.some(r=>r.animal===selected.id)&&<Empty>No activities have been recorded for this livestock.</Empty>}
    </div>}
    {(section==="finance"||section==="reports")&&<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[["Received",totals.income],["Paid",totals.expense],["Outstanding to receive",totals.receivable],["Outstanding to pay",totals.payable]].map(([label,value])=><div key={label} className={surface}><p className="text-sm text-stone-600">{label}</p><p className="break-words text-lg font-semibold tabular-nums">{formatNaira(Number(value))}</p></div>)}
      <p className="col-span-full text-sm text-stone-600">Recorded cash difference: {formatNaira(totals.income-totals.expense)}. A farm record summary, not a bank balance or audited profit.</p>
    </div>}
    {section==="records"&&<div className={surface}>
      <h3 className="font-semibold">Feed inventory</h3>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">{stockRows(data).map(row=><li key={row.id} className="flex justify-between gap-3 rounded-lg bg-stone-50 p-3 text-sm"><span>{row.name}{row.threshold>0&&row.quantity<=row.threshold&&<span className="ml-2 text-amber-800">Low stock</span>}</span><strong>{row.quantity} {row.unit}</strong></li>)}</ul>
    </div>}
    <div className={surface}>
      <h3 className="mb-3 font-semibold">{section==="livestock"?"Livestock directory":"Activity history"}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Search"><input className={field} type="search" value={query} onChange={e=>{setQuery(e.target.value);setLimit(12)}} placeholder={section==="livestock"?"Name, tag or breed":"Activity or notes"}/></Field>
        <Field label="Species"><select className={field} value={species} onChange={e=>setSpecies(e.target.value)}><option value="">All species</option>{speciesList.map(s=><option key={s}>{s}</option>)}</select></Field>
        <Field label="Animal or group"><select className={field} value={groupFilter} onChange={e=>setGroupFilter(e.target.value)}><option value="">All livestock</option><AnimalOptions data={data} groups={section==="livestock"}/></select></Field>
        {section==="livestock"?<>
          <Field label="Lifecycle"><select className={field} value={status} onChange={e=>setStatus(e.target.value)}><option value="">Any status</option><option value="active">Active</option><option value="sold">Sold</option><option value="deceased">Deceased</option><option value="transferred">Transferred</option></select></Field>
          <Field label="Tracking"><select className={field} value={trackingFilter} onChange={e=>setTrackingFilter(e.target.value)}><option value="">Any tracking status</option><option value="paired">With device</option><option value="unpaired">Without device</option></select></Field>
        </>:<>
          <Field label="Activity"><select className={field} value={kind} onChange={e=>setKind(e.target.value)}><option value="">Any activity</option>{Array.from(new Set([...activities,...kinds,"Initial registration","Individual identification"])).map(k=><option key={k}>{k}</option>)}</select></Field>
          <Field label="From"><input type="date" className={field} value={from} onChange={e=>setFrom(e.target.value)}/></Field>
          <Field label="To"><input type="date" className={field} value={to} min={from} onChange={e=>setTo(e.target.value)}/></Field>
        </>}
      </div>
      <ul className="mt-4 grid gap-2 divide-y divide-stone-100">
        {section==="livestock"?filteredAnimals.slice(0,limit).map(a=><li key={a.id}>
          <button type="button" onClick={()=>{setSelection(a.id);setActiveForm(null)}} className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-3 text-left hover:bg-stone-50">
            <span><strong className="block text-sm">{a.name}</strong><span className="text-sm text-stone-600">{d.animals[a.id]?.otherSpecies??a.species}{a.tag?" · "+a.tag:" · "+livestockCount(a,animals)+" head"}</span></span><span className="text-sm capitalize text-stone-600">{data.incidents.some(i=>i.animal===a.id&&i.state==="Open")?"Missing":a.state}</span>
          </button>
        </li>):filteredRecords.filter(r=>section!=="finance"||Boolean(d.records[r.id]?.money)).slice(0,limit).map(r=>{
          const m=d.records[r.id];const latest=m?.corrections?.at(-1);const animal=data.animals.find(a=>a.id===r.animal);
          return <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
            <div><strong>{m?.activity??r.kind}</strong><p className="text-stone-600">{friendlyDate(m?.effective??r.at)} · {animal?.name??"Whole farm"}{m?.unit?" · "+r.quantity+" "+m.unit:""}</p>
              {(latest?.note||r.note)&&<p className="mt-1 break-words">{latest?.note??r.note}</p>}
              {r.due&&<p className="mt-1 text-amber-800">Follow-up: {friendlyDate(r.due)}</p>}
              {m?.money&&<p className="mt-1">Total {formatNaira(m.money.total)} · Exchanged {formatNaira(m.money.paid)} · Open {formatNaira(m.money.total-m.money.paid)}</p>}
              {latest&&<details className="mt-1 text-stone-600"><summary>Correction history</summary><p>Original note: {r.note||"None"}</p>{m?.corrections?.map(c=><p key={c.at}>{friendlyDate(c.at)}: {c.reason}</p>)}</details>}
            </div>
            {canWrite&&section==="records"&&<button className={secondary} type="button" onClick={()=>{setSelection(r.id);setActiveForm("correction")}}>Correct note</button>}
          </li>;
        })}
      </ul>
      {(section==="livestock"?filteredAnimals.length:section==="finance"?filteredRecords.filter(r=>d.records[r.id]?.money).length:filteredRecords.length)===0&&
        <Empty>{section==="livestock"?"No livestock match these filters. Register an animal or group to start your inventory.":"No records match the selected filters."}</Empty>}
      {(section==="livestock"?filteredAnimals.length:section==="finance"?filteredRecords.filter(r=>d.records[r.id]?.money).length:filteredRecords.length)>limit&&
        <button className={secondary} type="button" onClick={()=>setLimit(n=>n+12)}>Show more</button>}
    </div>
  </section>;
}
function Operation({title,action,run,close,children}:{title:string;action:string;run:Props["run"];close:()=>void;children:ReactNode}) {
  const [sending,setSending]=useState(false);
  const [error,setError]=useState("");
  const inFlight=useRef(false);
  const attempt=useRef({ fingerprint:"", token:"" });
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(inFlight.current)return;
    inFlight.current=true;
    setSending(true);setError("");
    try{
      const fields:Input={};
      new FormData(e.currentTarget).forEach((value,key)=>{fields[key]=String(value);});
      const fingerprint=JSON.stringify(fields);
      if(attempt.current.fingerprint!==fingerprint)attempt.current={fingerprint,token:globalThis.crypto.randomUUID()};
      fields.token=attempt.current.token;
      const result=await run(action,fields);
      if(result===false){setError("Could not save. Review the fields and try again.");return;}
      close();
    }catch(e){setError(e instanceof Error?e.message:"Could not save. Try again.");}
    finally{inFlight.current=false;setSending(false);}
  }
  return <form className={surface} onSubmit={submit}>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">{title}</h3><button type="button" className={secondary} onClick={close}>Cancel</button></div>
    <fieldset disabled={sending} className="grid min-w-0 gap-3 sm:grid-cols-2">{children}</fieldset>
    {error&&<p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    <button className={actionClass+" mt-4"} type="submit" disabled={sending}>{sending?"Saving…":"Save"}</button>
  </form>;
}
function AnimalForm({data,scope,run,close}:{data:View;scope:string;run:Props["run"];close:()=>void}) {
  const [mode,setMode]=useState("Individual");
  const [species,setSpecies]=useState("");
  const [photo,setPhoto]=useState("");
  const [photoMessage,setPhotoMessage]=useState("");
  const [group,setGroup]=useState(scope);
  const [association,setAssociation]=useState("existing");
  const related=data.animals.find(a=>a.id===group);
  return <Operation title="Register livestock" action="livestock:register" run={run} close={close}>
    <Field label="Registration type"><select name="mode" className={field} value={mode} onChange={e=>{setMode(e.target.value);setGroup("");}}><option>Individual</option><option>Group</option></select></Field>
    {mode==="Individual"&&<Field label="Link to a group (optional)"><select name="group" className={field} value={group} onChange={e=>setGroup(e.target.value)}><option value="">No group</option><AnimalOptions data={data} groups/></select></Field>}
    {related?<><p className="col-span-full text-sm text-stone-600">This animal will use the group's species: {related.species}.</p>
      <Field label="Group association"><select name="groupPurpose" className={field} value={association} onChange={e=>setAssociation(e.target.value)}><option value="existing">Identify an animal already counted</option><option value="new">Add an animal newly acquired or born</option></select></Field></>:<Field label="Species"><select name="species" className={field} value={species} onChange={e=>setSpecies(e.target.value)} required><option value="">Choose species</option>{speciesList.map(s=><option key={s}>{s}</option>)}</select></Field>}
    {!related&&species==="Other"&&<Field label="Species name"><input name="otherSpecies" className={field} required maxLength={80}/></Field>}
    <Field label="Name (optional)"><input className={field} name="name" maxLength={100}/></Field>
    {mode==="Group"?<Field label="Starting population"><input className={field} name="quantity" type="number" min="1" step="1" required/></Field>:<>
      <Field label="Ear tag or external ID (optional)"><input className={field} name="externalTag" maxLength={100}/></Field>
      <Field label="Identifier issuer or system (optional)"><input className={field} name="identifierIssuer" maxLength={100}/></Field>
    </>}
    <Field label="Breed (optional)"><input className={field} name="breed" maxLength={100}/></Field>
    <Field label={mode==="Group"?"Sex composition (optional)":"Sex (optional)"}><select className={field} name="sex"><option value="">Not recorded</option><option>Male</option><option>Female</option>{mode==="Group"&&<option>Mixed</option>}</select></Field>
    {mode==="Individual"&&<><Field label="Date of birth (optional)"><input className={field} name="born" type="date" max={localToday()}/></Field><Field label="Weight in kg (optional)"><input className={field} name="weight" type="number" min="0.001" step="0.001"/></Field></>}
    <Field label="Date acquired (optional)"><input className={field} name="acquired" type="date" max={localToday()}/></Field>
    {(!related||association==="new")&&<>
      <Field label="Origin"><select className={field} name="acquisitionSource"><option>Acquired or existing stock</option><option>Born on farm</option></select></Field>
      <Field label="Acquisition cost in ₦ (optional)"><input className={field} name="cost" inputMode="decimal"/></Field>
      <Field label="Amount paid in ₦ (optional)"><input className={field} name="paid" inputMode="decimal"/></Field>
    </>}
    <Field label="Production purpose (optional)"><input className={field} name="purpose" maxLength={100}/></Field>
    <Field label="Photo (optional, up to 130 KB)"><input className={field} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];setPhoto("");setPhotoMessage("");if(!f)return;if(f.size>130000||!["image/jpeg","image/png","image/webp"].includes(f.type)){setPhotoMessage("Choose a JPEG, PNG or WebP image under 130 KB.");e.target.value="";return;}const r=new FileReader();r.onload=()=>setPhoto(String(r.result));r.onerror=()=>setPhotoMessage("The photo could not be opened.");r.readAsDataURL(f);}}/></Field>
    {photoMessage&&<p className="col-span-full text-sm text-red-800" role="alert">{photoMessage}</p>}
    <input type="hidden" name="photo" value={photo}/>
    <Field label="Notes (optional)"><textarea className={field} name="notes" maxLength={500}/></Field>
  </Operation>;
}
function RecordForm({data,scope,run,close}:{data:View;scope:string;run:Props["run"];close:()=>void}){
  const [activity,setActivity]=useState("");
  const [animal,setAnimal]=useState(scope);
  const [stock,setStock]=useState("");
  const [payment,setPayment]=useState("");
  const [production,setProduction]=useState("");
  const animalData=data.animals.find(a=>a.id===animal);
  const needsAnimal=recordAnimalKinds.includes(activity);
  const feed=feedKinds.includes(activity);
  const count=["Livestock purchase","Livestock sale","Birth","Death","Inventory correction"].includes(activity)||(activity==="Group movement"&&!animalData?.tag);
  const quantity=feed||count||["Production","Weight"].includes(activity);
  const money=moneyKinds.includes(activity);
  return <Operation title="Add farm record" action="livestock:record" run={run} close={close}>
    <Field label="What happened?"><select className={field} name="activity" value={activity} onChange={e=>{setActivity(e.target.value);setStock("");setPayment("");setProduction("");}} required><option value="">Choose an activity</option>{activities.map(a=><option key={a}>{a}</option>)}</select></Field>
    <Field label="Activity date"><input className={field} name="effective" type="date" defaultValue={localToday()} max={localToday()} required/></Field>
    <Field label="Applies to"><select className={field} name="animal" value={animal} onChange={e=>{setAnimal(e.target.value);setProduction("");}} required={needsAnimal}><option value="">{needsAnimal?"Choose an animal or group":"Whole farm"}</option><AnimalOptions data={data}/></select></Field>
    {!needsAnimal&&!animal&&<Field label="Species (optional)"><select className={field} name="species"><option value="">Whole farm</option>{speciesList.map(s=><option key={s}>{s}</option>)}</select></Field>}
    {activity==="Group movement"&&<Field label="Move to group"><select className={field} name="target" required><option value="">Choose group</option><AnimalOptions data={data} groups/></select></Field>}
    {activity==="Inventory correction"&&<Field label="Adjustment"><select className={field} name="adjustment"><option value="add">Add to group count</option><option value="remove">Remove from group count</option></select></Field>}
    {feed&&<Field label="Feed source"><select className={field} name="stock" value={stock} onChange={e=>setStock(e.target.value)} required><option value="">Choose a feed source</option>{stockRows(data).map(s=><option key={s.id} value={s.id}>{s.name} · {s.unit}</option>)}{activity==="Feeding"&&<option value="non-stock">Grazing or other non-stock feed</option>}{["Feed purchase","Feed stock opening"].includes(activity)&&<option value="new">Add a new feed item</option>}</select></Field>}
    {stock==="new"&&<><Field label="Feed name"><input className={field} name="stockName" required maxLength={100}/></Field><Field label="Unit"><select className={field} name="unit"><option>kg</option><option>bags</option><option>litres</option><option>bales</option></select></Field><Field label="Low-stock threshold (optional)"><input className={field} name="threshold" type="number" min="0" step="0.001"/></Field></>}
    {activity==="Production"&&<Field label="Product"><select className={field} name="production" value={production} onChange={e=>setProduction(e.target.value)} required><option value="">Choose product</option>{productionOptions(animalData).map(p=><option key={p}>{p}</option>)}</select></Field>}
    {activity==="Production"&&production==="Other"&&<Field label="Production unit"><input className={field} name="unit" required maxLength={30}/></Field>}
    {quantity&&<Field label={count?"Number of animals":activity==="Weight"?"Weight (kg)":"Quantity"}><input className={field} name="quantity" type="number" min={count?"1":"0.001"} step={count?"1":"0.001"} defaultValue={count?"1":undefined} required/></Field>}
    {money&&<>
      <Field label={"Total value in ₦"+(["Income","Expense"].includes(activity)?"":" (optional)")}><input className={field} name="total" inputMode="decimal" required={["Income","Expense"].includes(activity)}/></Field>
      <Field label="Payment"><select className={field} name="payment" value={payment} onChange={e=>setPayment(e.target.value)}><option value="">Not recorded</option><option value="paid">Fully paid</option><option value="partial">Partially paid</option><option value="open">Outstanding</option></select></Field>
      {payment==="partial"&&<Field label="Amount already exchanged in ₦"><input className={field} name="paid" inputMode="decimal" required/></Field>}
    </>}
    {activity==="Livestock sale"&&<Field label="Has the sale been completed?"><select className={field} name="completed" required><option value="">Confirm sale state</option><option value="yes">Yes, completed</option><option value="no">No, still pending</option></select></Field>}
    {activity==="Vaccination"&&<Field label="Follow-up date (optional)"><input className={field} type="date" name="due"/></Field>}
    <Field label={activity==="Illness"?"Signs observed":activity==="Inventory correction"?"Reason for correction":"Notes (optional)"}><textarea className={field} name="note" maxLength={500} required={["Illness","Inventory correction"].includes(activity)}/></Field>
  </Operation>;
}
