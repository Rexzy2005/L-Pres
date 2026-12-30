"use client";

import {useState} from "react";
import { live,liveDownload } from "@/lib/ilms-live-client";
import { Select } from "../select";
import { Box,Empty,Field,Loading,Notice,Pager,SaveForm,button,err,formatDate,human,input,opt,query,text,useResource, type Farm,type FarmRecord,type Species } from "./farm-shared";

type Report = {kind:string;scope:string;total_records:number;total_rows:number;metrics:Record<string,unknown>;rows:{record_id:string|null;activity:string;effective_on:string|null;species:string|null;quantity:string|null;unit:string|null;amount:string|null;settled:string|null;evidence:string|null;reported_count:number|null;verified_count:number|null}[]};
const exportSize=2000;
const maxExportRows=100000+exportSize; // Highest allowed start offset plus a final file.
const kinds=[opt("Livestock population","population"),opt("Farm activity","activity"),opt("Health and vaccination","health"),opt("Feed and inventory","feed"),opt("Production","production"),opt("Income and expenses","finance")];
function valueText(value:unknown){return value===null||value===undefined?"Not recorded":typeof value==="number"?value.toLocaleString("en-NG"):typeof value==="boolean"?value?"Yes":"No":typeof value==="string"?value:JSON.stringify(value)}
function Metrics({data}:{data:Report}){
 return <dl className="grid gap-3 sm:grid-cols-2">{Object.entries(data.metrics).map(([name,value])=><div className="rounded-xl bg-stone-50 p-3" key={name}>
 <dt className="text-xs font-semibold text-stone-700">{human(name)}</dt>
 <dd className="mt-1 break-words text-sm text-emerald-950">{Array.isArray(value)?(value.length?<ul>{value.map((item,i)=><li key={i}>{typeof item==="object"&&item?Object.entries(item).map(([k,v])=>human(k)+": "+valueText(v)).join(" · "):valueText(item)}</li>)}</ul>:"None recorded"):value&&typeof value==="object"?<ul>{Object.entries(value).map(([k,v])=><li key={k}>{human(k)}: {valueText(v)}</li>)}</ul>:valueText(value)}</dd>
 </div>)}</dl>
}
export function LiveReport({farm,farms,institution,species,revision,refresh}:{farm?:Farm;farms:Farm[];institution:boolean;species:Species[];revision:number;refresh:()=>void}){
 const [kind,setKind]=useState("activity"),[start,setStart]=useState(""),[end,setEnd]=useState(""),[category,setCategory]=useState(""),[evidence,setEvidence]=useState(""),[district,setDistrict]=useState(""),[offset,setOffset]=useState(0);
 const [part,setPart]=useState(0);
 const [working,setWorking]=useState(false),[failure,setFailure]=useState("");
 const [reviewFarm,setReviewFarm]=useState(""),[reviewRecord,setReviewRecord]=useState(""),[reviewOffset,setReviewOffset]=useState(0);
 const bad=!!(start&&end&&start>end);
 const params={farm_id:farm?.id,start,end,species:category,evidence,district,offset,limit:30};
 const data=useResource<Report>(bad?null:query("/reports/"+kind,params),revision);
 const review=useResource<FarmRecord[]>(institution&&reviewFarm?query("/farms/"+reviewFarm+"/records",{offset:reviewOffset,limit:30}):null,revision);
 const total=data.data?.total_rows??0;
 const tooLarge=total>maxExportRows;
 const parts=tooLarge?0:Math.ceil(total/exportSize);
 const selected=part<parts?part:0;
 const disabled=working||bad||!data.data||data.refreshing||tooLarge;
 async function download(){if(disabled)return;setFailure("");setWorking(true);try{
   const suffix=parts>1?"-part-"+(selected+1):"";
   await liveDownload(query("/reports/"+kind+"/export",{...params,offset:selected*exportSize,limit:exportSize}),"ilms-"+kind+suffix+".csv");
 }catch(e){setFailure(err(e))}finally{setWorking(false)}}
 const changed=(setter:(v:string)=>void,v:string)=>{setter(v);setOffset(0);setPart(0);setFailure("")};
 return <div className="grid gap-4">
 <Box title={institution?"Authorized institutional reports":"Farm reports"} aside={<button className={button} type="button" onClick={()=>void download()} disabled={disabled}>{working?"Exporting…":"Export CSV"}</button>}>
 <p className="mb-4 text-sm text-stone-600">CSV exports are audited. {institution?"Only grouped results are included.":"Each file includes up to 2,000 matching records."}</p>
 {tooLarge&&<Notice error>Choose a shorter date range or narrow the filters to export at most 102,000 rows.</Notice>}
 {parts>1&&<div className="mb-4 grid gap-2">
   <Select label="CSV rows" value={String(selected)} disabled={working} onValueChange={v=>setPart(Number(v))}
     options={Array.from({length:parts},(_,i)=>opt("Rows "+valueText(i*exportSize+1)+" to "+valueText(Math.min(total,(i+1)*exportSize)),String(i)))}/>
   <p className="text-sm">Download each range separately. Totals cover all matches, not just this file. If records change between downloads, run the report again.</p>
 </div>}
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
  <Select label="Report type" value={kind} onValueChange={v=>changed(setKind,v)} options={kinds}/>
  <Select label="Species" value={category} onValueChange={v=>changed(setCategory,v)} options={[opt("All species",""),...species.map(s=>opt(s.label,s.code))]}/>
  <Select label="Evidence" value={evidence} onValueChange={v=>changed(setEvidence,v)} options={[opt("All records",""),opt("Institutionally verified","verified"),opt("Reported, not verified","reported")]}/>
  {institution&&<Select label="District" value={district} onValueChange={v=>changed(setDistrict,v)} options={[opt("All authorized districts",""),...Array.from(new Set(farms.map(f=>f.district))).sort().map(d=>opt(d))]}/>}
  <Field label="From"><input className={input} type="date" value={start} onChange={e=>changed(setStart,e.target.value)}/></Field>
  <Field label="To"><input className={input} type="date" value={end} onChange={e=>changed(setEnd,e.target.value)}/></Field>
 </div>
 {bad&&<Notice error>End date cannot be before start date.</Notice>}{failure&&<Notice error>{failure}</Notice>}
 </Box>
 {!bad&&<Box title="Report results"><Loading {...data}>{data.data&&<><Metrics data={data.data}/><h3 className="mt-5 text-sm font-semibold">Matching report rows</h3>
 {!data.data.rows.length&&<Empty>No records match these filters.</Empty>}
 <ul className="mt-2 divide-y divide-emerald-900/10">{data.data.rows.map((r,i)=><li key={r.record_id??i} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
  <strong>{human(r.activity)}{r.species?" · "+human(r.species):""}</strong>
  <span>{institution?(r.verified_count??0)+" verified · "+(r.reported_count??0)+" reported":(r.effective_on?formatDate(r.effective_on)+" · ":"")+(r.quantity??"")+(r.unit?" "+r.unit:"")+" · "+(r.evidence==="verified"?"Institutionally verified":"Reported, not verified")}</span>
 </li>)}</ul>
 <Pager offset={offset} count={data.data.rows.length} total={data.data.total_rows} update={setOffset}/>
 </>}</Loading></Box>}
 {institution&&<Box title="Verify a farm record"><p className="mb-4 text-sm text-stone-600">Review a specific record and reference its supporting evidence. Farm-profile verification does not verify its records.</p>
 <Select label="Farm to review" value={reviewFarm} options={[opt("Choose a farm",""),...farms.map(f=>opt(f.name+" · "+f.district,f.id))]} onValueChange={v=>{setReviewFarm(v);setReviewRecord("");setReviewOffset(0)}}/>
 {reviewFarm&&<div className="mt-4"><Loading {...review}><SaveForm disabled={!reviewRecord} label="Verify record" onSave={async (v,idempotency_key)=>{await live("/records/"+reviewRecord+"/evidence",{method:"POST",data:{reference:text(v,"reference"),idempotency_key}});refresh()}}>
  <Select name="record" label="Record" value={reviewRecord} onValueChange={setReviewRecord} required options={(review.data??[]).map(r=>opt(formatDate(r.effective_on)+" · "+human(r.activity)+" · "+r.id.slice(0,8),r.id))}/>
  <Field label="Evidence reference"><input name="reference" className={input} required minLength={3} maxLength={160}/></Field>
  {reviewRecord&&<p className="col-span-full text-sm text-stone-700">{review.data?.find(x=>x.id===reviewRecord)?.note||"There are no notes on this record."}</p>}
 </SaveForm><Pager offset={reviewOffset} count={review.data?.length??0} update={v=>{setReviewRecord("");setReviewOffset(v)}}/></Loading></div>}
 </Box>}
 </div>
}
