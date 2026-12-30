"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { live, type LiveActor } from "@/lib/ilms-live-client";
import { Select } from "../select";
import { FarmProfileForm, RegisterAnimal, RecordForm, activityOptions, animalOptions } from "./farm-forms";
import { LiveReport } from "./farm-reports";
import {
 Box,Empty,Field,Loading,Notice,Pager,SaveForm,button,secondary,input,err,formatDate,human,today,money,opt,query,text,useResource,useFarmChoices,
 type Animal,type Farm,type FarmRecord,type Ledger,type Species,type Stock,type Transfer,
} from "./farm-shared";

const statuses=["active","sold","deceased","transferred","lost","archived"];
type Identifier={id:string;issuer:string;value:string;active:boolean};
type Correction={id:string;note:string;reason:string;created_at:string};

function Livestock({farm,farms,species,animals,section,revision,refresh,owner,register}:{register:boolean;farm?:Farm;farms:Farm[];species:Species[];animals:Animal[];section:string;revision:number;refresh:()=>void;owner:boolean}){
 const [search,setSearch]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState(""),[offset,setOffset]=useState(0),[selected,setSelected]=useState(""),[showForm,setShowForm]=useState(register),[showDetails,setShowDetails]=useState(false);
 const list=useResource<Animal[]>(query("/animals",{farm_id:farm?.id,species:category,status,search,offset,limit:30}),revision);
 useEffect(()=>{if(showForm)document.querySelector<HTMLInputElement>('#register input[name="name"]')?.focus()},[showForm]);
 const tags=useResource<Identifier[]>(selected?"/animals/"+selected+"/identifiers":null,revision);
 const current=list.data?.find(x=>x.id===selected);
 return <div className="grid gap-4">
 {owner&&farm&&<Box title={farm.name} aside={<button type="button" className={button} onClick={()=>setShowForm(!showForm)}>{showForm?"Close registration":"Register livestock"}</button>}><p className="text-sm text-stone-600">{farm.community} · {farm.district}</p><button className={secondary+" mt-3"} type="button" onClick={()=>setShowDetails(!showDetails)}>{showDetails?"Close farm details":"Edit farm details"}</button></Box>}
 {owner&&farm&&showDetails&&<FarmProfileForm farm={farm} species={species} refresh={refresh}/>}
 {owner&&showForm&&farm&&<div id="register"><RegisterAnimal farm={farm} species={species} animals={animals} refresh={refresh}/></div>}
 <Box title={section==="registry"?"Livestock in your assigned scope":"Livestock registry"}>
  <div className="grid gap-3 sm:grid-cols-3">
   <Field label="Search by name or identifier"><input className={input} type="search" value={search} onChange={e=>{setSearch(e.target.value);setSelected("");setOffset(0)}} maxLength={100}/></Field>
   <Select label="Filter by species" value={category} onValueChange={v=>{setCategory(v);setSelected("");setOffset(0)}} options={[opt("All species",""),...species.map(s=>opt(s.label,s.code))]}/>
   <Select label="Status" value={status} onValueChange={v=>{setStatus(v);setSelected("");setOffset(0)}} options={[opt("Any status",""),...statuses.map(x=>opt(human(x),x))]}/>
  </div>
  <div className="mt-4"><Loading {...list}>
   {list.data?.length===0&&<Empty>No livestock match these filters.</Empty>}
   <ul className="divide-y divide-emerald-900/10">{list.data?.map(a=><li key={a.id}><button className="flex min-h-14 w-full flex-wrap items-center justify-between gap-2 text-left text-sm hover:text-emerald-900" type="button" onClick={()=>setSelected(a.id===selected?"":a.id)} aria-expanded={selected===a.id}>
    <span><strong className="block">{a.name}</strong><small>{human(a.species)} · {a.kind==="group"?a.unidentified_count+" unidentified head":"Individual"}{section==="registry"&&farms.find(f=>f.id===a.farm_id)?" · "+farms.find(f=>f.id===a.farm_id)?.name:""}</small></span>
    <span className="rounded-full bg-emerald-50 px-2 py-1 text-xs">{human(a.status)}</span></button></li>)}</ul>
   <Pager offset={offset} count={list.data?.length??0} update={v=>{setOffset(v);setSelected("")}}/>
  </Loading></div>
 </Box>
 {current&&<Box title={current.name}><dl className="grid gap-2 text-sm sm:grid-cols-2">
  <div><dt className="text-stone-600">Livestock reference</dt><dd className="break-all">{current.id}</dd></div>
  <div><dt className="text-stone-600">Species and status</dt><dd>{human(current.species)} · {human(current.status)}</dd></div>
  {Object.entries(current.attributes).map(([k,v])=><div className="break-words" key={k}><dt className="text-stone-600">{human(k)}</dt><dd>{String(v)}</dd></div>)}
 </dl><div className="mt-3"><Loading {...tags}>{tags.data?.length?<ul className="text-sm">{tags.data.map(t=><li key={t.id}>{t.issuer}: {t.value}{t.active?"":" (historical)"}</li>)}</ul>:<Empty>No external identifiers recorded.</Empty>}</Loading></div></Box>}
 {owner&&farm&&<Custody farm={farm} animals={animals} revision={revision} refresh={refresh}/>}
 </div>
}

function Custody({farm,animals,revision,refresh}:{farm:Farm;animals:Animal[];revision:number;refresh:()=>void}){
 const [code,setCode]=useState<{code:string;expires_at:string}|null>(null),[failure,setFailure]=useState(""),[busy,setBusy]=useState(false),[offset,setOffset]=useState(0);
 const transfers=useResource<Transfer[]>(query("/farms/"+farm.id+"/custody",{offset,limit:30}),revision);
 async function requestCode(){if(busy)return;setBusy(true);setFailure("");setCode(null);try{
  setCode(await live("/farms/"+farm.id+"/custody/receiving-code",{method:"POST"}));
 }catch(e){setFailure(err(e))}finally{setBusy(false)}}
 async function decide(id:string,decision:string){if(busy)return;setBusy(true);setFailure("");try{
  await live("/custody/"+id+"/decision",{method:"POST",data:{decision}});refresh();
 }catch(e){setFailure(err(e))}finally{setBusy(false)}}
 return <Box title="Transfer livestock custody" aside={<button type="button" className={secondary} onClick={()=>void requestCode()} disabled={busy}>Generate receiving code</button>}>
 <p className="mb-4 text-sm text-stone-600">The receiving farm approves a transfer. Generating a new code replaces the previous one; only share it with the sending farmer.</p>
 {failure&&<Notice error>{failure}</Notice>}{code&&<Notice>Receiving code: <code className="break-all font-semibold">{code.code}</code>. Expires {formatDate(code.expires_at)}.</Notice>}
 <SaveForm disabled={!animalOptions(animals).length} label="Request custody transfer" onSave={async(v,idempotency_key)=>{
   await live("/farms/"+farm.id+"/custody",{method:"POST",data:{animal_id:text(v,"animal_id"),receiving_code:text(v,"receiving_code"),quantity:Number(text(v,"quantity")),idempotency_key}});refresh();
 }}>
 <Select name="animal_id" label="Livestock" required options={animalOptions(animals)}/>
 <Field label="Quantity"><input className={input} name="quantity" type="number" min="1" step="1" max="1000000" defaultValue={1} required/></Field>
 <Field label="Receiving code"><input className={input} name="receiving_code" autoComplete="off" minLength={16} maxLength={24} pattern="[A-Fa-f0-9]+" required/></Field>
 </SaveForm>
 <div className="mt-4"><Loading {...transfers}>
 {transfers.data?.length===0&&<Empty>No custody transfers recorded.</Empty>}
 <ul className="divide-y divide-emerald-900/10">{transfers.data?.map(r=><li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><strong>{r.target_farm_id===farm.id?"Incoming":"Outgoing"} · {r.quantity} head</strong><p>{human(r.status)} · {formatDate(r.created_at)} · Ref {r.id.slice(0,8)}</p></div>
 {r.status==="pending"&&<div className="flex flex-wrap gap-2">{(r.target_farm_id===farm.id?["accept","decline"]:["cancel"]).map(action=><button className={secondary} key={action} type="button" disabled={busy} onClick={()=>void decide(r.id,action)}>{human(action)}</button>)}</div>}</li>)}</ul>
 <Pager offset={offset} count={transfers.data?.length??0} update={setOffset}/>
 </Loading></div>
 </Box>
}

function Records({farm,animals,species,revision,refresh,assisted,anchor,linked}:{anchor:string;linked?:FarmRecord;farm:Farm;animals:Animal[];species:Species[];revision:number;refresh:()=>void;assisted:boolean}){
 const [filter,setFilter]=useState(""),[offset,setOffset]=useState(0),[start,setStart]=useState(""),[end,setEnd]=useState(""),[record,setRecord]=useState<FarmRecord|null>(linked??null),[add,setAdd]=useState(false);
 const stocks=useFarmChoices<Stock>("/farms/"+farm.id+"/feed-stock",revision);
 useEffect(()=>{
  if(anchor==="#add-record") document.querySelector<HTMLButtonElement>('#add-record [role="combobox"]')?.focus();
  if(linked?.id) document.getElementById("record-"+linked.id)?.focus();
 },[anchor,linked?.id]);
 const records=useResource<FarmRecord[]>(query("/farms/"+farm.id+"/records",{activity:filter,start,end,offset,limit:30}),revision);
 const corrections=useResource<Correction[]>(record&&!assisted?"/records/"+record.id+"/corrections":null,revision);
 return <div className="grid gap-4">
 <Box title="Feed inventory" aside={!assisted&&<button type="button" className={secondary} onClick={()=>setAdd(!add)}>{add?"Close feed setup":"Add inventory item"}</button>}><Loading {...stocks}>
  {stocks.data?.length===0&&<Empty>No feed inventory has been registered.</Empty>}
  <ul className="divide-y divide-emerald-900/10">{stocks.data?.map(s=><li className="flex flex-wrap justify-between gap-2 py-2 text-sm" key={s.id}><strong>{s.name}</strong><span>{s.balance} {s.unit}{Number(s.balance)<=Number(s.reorder_level)?" · Low stock":""}</span></li>)}</ul>
 </Loading></Box>
 {add&&!assisted&&<Box title="Register a feed inventory item"><SaveForm label="Register item" onSave={async(v,idempotency_key)=>{
  await live("/farms/"+farm.id+"/feed-stock",{method:"POST",data:{name:text(v,"name"),unit:text(v,"unit"),reorder_level:text(v,"reorder_level")||"0",idempotency_key}});refresh();
 }}>
 <Field label="Feed name"><input className={input} name="name" required maxLength={120}/></Field>
 <Select label="Unit" name="unit" required options={["kg","bags","litres","bales","tonnes"].map(x=>opt(x))}/>
 <Field label="Low-stock threshold"><input className={input} name="reorder_level" type="number" min="0" step="0.001"/></Field>
 </SaveForm></Box>}
 <div id="add-record"><RecordForm farm={farm} species={species} animals={animals} stock={stocks.data??[]} refresh={refresh} assisted={assisted}/></div>
 <Box title="Recorded activity">
  <div className="grid gap-3 sm:grid-cols-3">
   <Select label="Activity filter" value={filter} onValueChange={v=>{setFilter(v);setOffset(0)}} options={[opt("All activities",""),...activityOptions]}/>
   <Field label="From"><input className={input} type="date" value={start} onChange={e=>{setStart(e.target.value);setOffset(0)}}/></Field>
   <Field label="To"><input className={input} type="date" value={end} min={start||undefined} onChange={e=>{setEnd(e.target.value);setOffset(0)}}/></Field>
  </div>
  <div className="mt-3"><Loading {...records}>
   {records.data?.length===0&&<Empty>No activity is recorded for these filters.</Empty>}
   <ul className="divide-y divide-emerald-900/10">{records.data?.map(r=><li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm"><div>
    <strong>{human(r.activity)} · {formatDate(r.effective_on)}</strong><p>{animals.find(a=>a.id===r.animal_id)?.name??(r.animal_id?"Livestock reference "+r.animal_id.slice(0,8):"Whole farm")} · {r.quantity} {r.unit}</p>
    {r.note&&<p className="max-w-prose break-words text-stone-700">{r.note}</p>}{r.follow_up_on&&<p>Follow-up {formatDate(r.follow_up_on)}</p>}</div>
    {!assisted&&<button type="button" className={secondary} onClick={()=>setRecord(record?.id===r.id?null:r)}>Review or correct</button>}
   </li>)}</ul><Pager offset={offset} count={records.data?.length??0} update={setOffset}/>
  </Loading></div>
 </Box>
 {record&&<div key={record.id} id={"record-"+record.id} tabIndex={-1} className="scroll-mt-24">
 <Box title={human(record.activity)+" · "+formatDate(record.effective_on)}>
  <p>{farm.name} · {animals.find(a=>a.id===record.animal_id)?.name??(record.animal_id?"Livestock reference "+record.animal_id.slice(0,8):"Whole farm")} · {record.quantity} {record.unit}</p>
  {record.note&&<p className="break-words">{record.note}</p>}
  {record.follow_up_on&&<p>Follow-up {formatDate(record.follow_up_on)}</p>}
 </Box>
 {!assisted&&<Box title={"Correction history · "+record.id.slice(0,8)}><div className="mb-4"><Loading {...corrections}>{corrections.data?.length?<ul>{corrections.data.map(c=><li className="py-2 text-sm" key={c.id}>{formatDate(c.created_at)} · {c.note} ({c.reason})</li>)}</ul>:<Empty>No corrections recorded.</Empty>}</Loading></div>
 <SaveForm label="Append a correction" onSave={async(v,idempotency_key)=>{await live("/records/"+record.id+"/corrections",{method:"POST",data:{note:text(v,"note"),reason:text(v,"reason"),idempotency_key}});refresh()}}>
 <Field label="Corrected note"><textarea className={input} name="note" required maxLength={500}/></Field>
 <Field label="Reason for correction"><textarea className={input} name="reason" required maxLength={500}/></Field>
 </SaveForm></Box>}
 </div>}
 </div>
}

type Settlement={id:string;amount:string;reason:string;effective_on:string};
function Finance({farm,revision,refresh}:{farm:Farm;revision:number;refresh:()=>void}){
 const [direction,setDirection]=useState(""),[offset,setOffset]=useState(0),[start,setStart]=useState(""),[end,setEnd]=useState(""),[active,setActive]=useState("");
 const ledger=useResource<Ledger[]>(query("/farms/"+farm.id+"/finance",{direction,start,end,offset,limit:30}),revision);
 const payments=useResource<Settlement[]>(active?"/finance/"+active+"/settlements":null,revision);
 const summary=useResource<{metrics:{received:string;paid:string;receivable:string;payable:string}}>(query("/reports/finance",{farm_id:farm.id,start,end,limit:1}),revision);
 return <div className="grid gap-4"><Box title="Recorded finances" aside={<Link href={"/workspace/records?farm="+farm.id+"#add-record"} className={secondary}>Add an income or expense record</Link>}>
 <p className="mb-3 text-sm text-stone-600">Recorded cash and outstanding amounts, not a bank balance. ILMS does not move money.</p>
 <div className="grid gap-3 sm:grid-cols-3"><Select label="Direction" value={direction} onValueChange={v=>{setDirection(v);setOffset(0)}} options={[opt("All entries",""),opt("Income","income"),opt("Expense","expense")]}/>
 <Field label="From"><input className={input} type="date" value={start} onChange={e=>{setStart(e.target.value);setOffset(0)}}/></Field><Field label="To"><input className={input} type="date" value={end} min={start||undefined} onChange={e=>{setEnd(e.target.value);setOffset(0)}}/></Field></div>
 <div className="mt-3"><Loading {...summary}>{summary.data&&<dl className="grid gap-3 sm:grid-cols-4">{Object.entries(summary.data.metrics).filter(([key])=>["received","paid","receivable","payable"].includes(key)).map(([key,value])=><div className="rounded-xl bg-stone-50 p-3" key={key}><dt className="text-sm">{human(key)}</dt><dd className="font-semibold">{money(value)}</dd></div>)}</dl>}</Loading></div>
 <div className="mt-3"><Loading {...ledger}>{ledger.data?.length===0&&<Empty>No financial entries in this view.</Empty>}
  <ul className="divide-y divide-emerald-900/10">{ledger.data?.map(e=><li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" key={e.id}><div><strong>{human(e.direction)} · {money(e.amount)}</strong><p>{money(e.settled)} exchanged · {money(e.outstanding)} outstanding · {human(e.payment_status)}</p></div><button className={secondary} type="button" onClick={()=>setActive(active===e.id?"":e.id)}>View settlement history</button></li>)}</ul>
  <Pager offset={offset} count={ledger.data?.length??0} update={v=>{setOffset(v);setActive("")}}/></Loading></div>
 </Box>{active&&<Box title={"Settlement history · "+active.slice(0,8)}>
  <div className="mb-3"><Loading {...payments}>{payments.data?.length?<ul>{payments.data.map(p=><li className="py-2 text-sm" key={p.id}>{formatDate(p.effective_on)} · {money(p.amount)} · {p.reason}</li>)}</ul>:<Empty>No settlements have been recorded.</Empty>}</Loading></div>
  <SaveForm label="Record settlement" onSave={async(v,idempotency_key)=>{await live("/finance/"+active+"/settlements",{method:"POST",data:{amount:text(v,"amount"),effective_on:text(v,"effective_on"),reason:text(v,"reason"),correction:v.has("correction"),idempotency_key}});refresh()}}>
   <Field label="Amount (₦)"><input className={input} name="amount" type="number" min="0.01" step="0.01" required/></Field><Field label="Effective date"><input className={input} name="effective_on" type="date" defaultValue={today()} max={today()} required/></Field><Field label="Reason"><input className={input} name="reason" maxLength={240} required/></Field><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="correction"/>Reverse part of a recorded settlement</label>
  </SaveForm>
 </Box>}</div>
}

function onNavigation(notify:()=>void){
 window.addEventListener("hashchange",notify);
 window.addEventListener("popstate",notify);
 return ()=>{window.removeEventListener("hashchange",notify);window.removeEventListener("popstate",notify)};
}
const currentLocation=()=>window.location.search+window.location.hash;
export function FarmLive({actor,section}:{actor:LiveActor;section:string}){
 const location=useSyncExternalStore<string|null>(onNavigation,currentLocation,()=>null);
 if(location===null)return <Notice>Loading from the server…</Notice>;
 const [search,fragment]=location.split("#");
 return <FarmWorkspace key={actor.id+":"+section+":"+location} actor={actor} section={section}
   requested={new URLSearchParams(search).get("farm")} anchor={fragment?"#"+fragment:""}/>;
}

function FarmWorkspace({actor,section,requested,anchor}:{actor:LiveActor;section:string;requested:string|null;anchor:string}){
 const [revision,setRevision]=useState(0),[selected,setSelected]=useState<string|null>(null),[addFarm,setAddFarm]=useState(false);
 const refresh=()=>setRevision(v=>v+1);
 const farms=useFarmChoices<Farm>("/farms",revision);
 const species=useResource<Species[]>("/species",0);
 const owner=["farmer","livestock-farmer"].includes(actor.role),institution=section==="institutional-reports",registry=section==="registry";
 const recordLink=section==="records"&&anchor.startsWith("#record-");
 const recordId=recordLink?anchor.slice(8):"";
 const validId=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(recordId);
 const linked=useResource<FarmRecord>(validId?"/records/"+recordId:null,revision);
 const choices=(farms.data??[]).filter(f=>f.farm_type==="livestock"&&(registry||f.active));
 // Pin the initial selection once. A refresh must never retarget an open form.
 if(selected===null&&farms.data&&!linked.loading){
  setSelected(institution||registry?"":recordLink?(linked.data?.farm_id??""):
    requested??(choices.length===1?choices[0].id:""));
 }
 const farm=addFarm?undefined:choices.find(f=>f.id===selected);
 const animals=useFarmChoices<Animal>(farm&&["livestock","records"].includes(section)?query("/animals",{farm_id:farm.id}):null,revision);
 const district=actor.lga??undefined;
 return <Loading error={farms.error??species.error??linked.error} loading={farms.loading||species.loading||linked.loading}>
  <div className="grid gap-4">
  {recordLink&&!validId&&<Notice error>This record link is invalid.</Notice>}
  {selected&&!addFarm&&!farm&&farms.refreshing&&<Notice>Loading the selected farm…</Notice>}
  {selected&&!addFarm&&!farm&&!farms.refreshing&&<Notice error>The selected farm is unavailable. Choose an active livestock farm to continue.</Notice>}
  {owner&&((!choices.length&&!farms.refreshing)||addFarm)&&<FarmProfileForm species={species.data??[]} district={district} refresh={created=>{if(created)setSelected(created.id);setAddFarm(false);refresh()}}/>}
  {!institution&&choices.length>0&&<div className="flex min-w-0 flex-wrap items-end gap-3">
   <Select className="min-w-0 max-w-full" label={registry?"Filter by farm":"Current farm"} placeholder="Choose a farm" value={farm?.id??""} onValueChange={v=>{setSelected(v);setAddFarm(false)}} options={[...(registry?[opt("All authorized farms","")]:[]),...choices.map(f=>opt(choices.length===1?f.name:f.name+" · "+f.community+" · "+f.id.slice(0,8),f.id))]}/>
   {owner&&<button type="button" className={secondary} onClick={()=>setAddFarm(!addFarm)}>{addFarm?"Close registration":"Register another farm"}</button>}
  </div>}
  {(institution||section==="reports"&&farm)&&<LiveReport key={farm?.id??"institution"} farm={farm} farms={farms.data??[]} institution={institution} species={species.data??[]} revision={revision} refresh={refresh}/>}
  {(registry||section==="livestock"&&farm)&&<Loading error={animals.error} loading={animals.loading}><Livestock register={anchor==="#register"} key={farm?.id??"registry"} farm={farm} farms={farms.data??[]} section={section} animals={animals.data??[]} species={species.data??[]} revision={revision} refresh={refresh} owner={owner}/></Loading>}
  {section==="records"&&farm&&<Loading error={animals.error} loading={animals.loading}><Records anchor={anchor} linked={linked.data?.farm_id===farm.id?linked.data:undefined} key={farm.id} farm={farm} animals={animals.data??[]} species={species.data??[]} revision={revision} refresh={refresh} assisted={["extension","extension-worker"].includes(actor.role)}/></Loading>}
  {section==="finance"&&farm&&<Finance key={farm.id} farm={farm} revision={revision} refresh={refresh}/>}
  {!institution&&!registry&&!farm&&!addFarm&&choices.length>0&&<Empty>Choose a livestock farm to continue.</Empty>}
  {!owner&&!institution&&!registry&&!choices.length&&<Empty>No active livestock farm is assigned to your account.</Empty>}
  </div>
 </Loading>
}
