"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { CalendarDays, ClipboardList, Download, FileCheck2, FileText, ShieldCheck } from "lucide-react";
import type { Input, View } from "@/lib/ilms/domain";
import {
  buildReport, EVIDENCE_OPTIONS, formatReportCell, REPORT_TYPES, reportAreas, reportCsv, reportError, reportEvidenceLabel,
  reportInputs, type ReportQuery,
} from "@/lib/ilms/reports";
import { Select } from "./select";

type Run = (action:string,input:Input)=>unknown|Promise<unknown>;
const INITIAL_QUERY:ReportQuery={type:"activity",from:"",to:"",area:"",evidence:""};
const panel="min-w-0 rounded-2xl bg-white p-4 shadow-[0_3px_18px_rgba(27,64,48,0.05)] ring-1 ring-inset ring-emerald-900/10 sm:p-6";
const input="h-12 w-full min-w-0 rounded-xl border border-emerald-950/15 bg-emerald-50/20 px-3 text-sm text-stone-950 outline-none transition hover:border-emerald-800/40 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/20";
const button="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900 disabled:cursor-not-allowed disabled:opacity-50";
const neutral="inline-flex min-h-11 items-center justify-center rounded-xl border border-emerald-900/15 px-4 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900";

function Table({headers,rows,caption}:{headers:string[];rows:(string|number)[][];caption:string}){
  const [limit,setLimit]=useState(12);
  return <>
    {rows.length?<div className="overflow-x-auto rounded-xl ring-1 ring-emerald-900/10" aria-label={caption} role="region" tabIndex={0}>
      <table className="w-full min-w-[28rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-emerald-50/60 text-emerald-950"><tr>{headers.map(h=><th className="px-3 py-3 align-top font-semibold" key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-emerald-900/10">{rows.slice(0,limit).map((row,index)=><tr key={index} className="align-top hover:bg-emerald-50/30">
          {row.map((value,column)=><td className="max-w-[24rem] px-3 py-3 [overflow-wrap:anywhere] tabular-nums" key={column}>{formatReportCell(value)}</td>)}
        </tr>)}</tbody>
      </table>
    </div>:<p className="rounded-xl bg-emerald-50/70 px-4 py-5 text-sm text-emerald-950">No records match these filters. Try a different date range or evidence filter.</p>}
    {rows.length>limit&&<button className={neutral+" mt-4"} type="button" onClick={()=>setLimit(n=>n+12)}>Show {Math.min(rows.length-limit,12)} more</button>}
  </>;
}

export function ReportWorkspace({data,run,institution=false}:{data:View;run:Run;institution?:boolean}){
  const heading=useId();
  const [query,setQuery]=useState<ReportQuery>(INITIAL_QUERY);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [recordId,setRecordId]=useState("");
  const [reference,setReference]=useState("");
  const report=useMemo(()=>buildReport(data,query,institution),[data,query,institution]);
  const areaOptions=[{value:"",label:"All authorized areas"},...reportAreas(data).map(area=>({label:area,value:area}))];
  const reviews=institution?reportInputs(data,{...query,evidence:""},true).reports:[];
  const review=reviews.find(x=>x.id===recordId);
  const queryError=reportError(query);
  function change(field:keyof ReportQuery,value:string){
    setQuery(prev=>({...prev,[field]:value}));setError("");setStatus("");
  }
  async function saveExport(){
    if(busy||queryError)return;
    setBusy(true);setError("");setStatus("");
    try{
      if(await run("report.export",query)===false){setError("This export couldn't be recorded. No file was downloaded.");return;}
      const href=URL.createObjectURL(new Blob([reportCsv(report,query)],{type:"text/csv;charset=utf-8"}));
      const a=document.createElement("a");a.href=href;a.download="ILMS-"+(institution?"institution-":"farm-")+query.type+".csv";a.click();
      window.setTimeout(()=>URL.revokeObjectURL(href),1500);
      setStatus("Report exported.");
    }catch(e){setError(e instanceof Error?e.message:"The export could not be completed.");}
    finally{setBusy(false);}
  }
  async function verify(e:FormEvent<HTMLFormElement>){
    e.preventDefault();if(!review||busy)return;
    setBusy(true);setError("");setStatus("");
    try{
      if(await run("report.verify",{id:review.id,reference})===false){setError("This review couldn't be recorded.");return;}
      setReference("");setStatus("Record verification saved and logged.");
    }catch(e){setError(e instanceof Error?e.message:"The review could not be saved.");}
    finally{setBusy(false);}
  }

  return <section aria-labelledby={heading} className="grid min-w-0 gap-5">
    <div className={panel}>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-900"><ClipboardList size={22} aria-hidden="true"/></span>
          <div><h2 className="text-xl font-semibold tracking-tight text-stone-950" id={heading}>{institution?"Institutional reports":"Farm reports"}</h2>
            <p className="mt-1 text-sm leading-6 text-stone-600">{institution?"Export activity summaries for your authorized areas.":"Review evidence and export a copy of your own farm records."}</p></div>
        </div>
        <button type="button" className={button} disabled={busy||!!queryError} onClick={()=>void saveExport()}><Download size={17} aria-hidden="true"/>{busy?"Working…":"Export CSV"}</button>
      </div>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Select label="Report type" options={REPORT_TYPES.map(x=>({...x}))} value={query.type} onValueChange={v=>change("type",v)}/>
        <Select label="Evidence status" options={EVIDENCE_OPTIONS.map(x=>({...x}))} value={query.evidence} onValueChange={v=>change("evidence",v)}/>
        {institution&&<Select label="Reporting area" options={areaOptions} value={query.area} onValueChange={v=>change("area",v)}/>}
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-stone-800"><span className="flex items-center gap-2"><CalendarDays size={15} aria-hidden="true"/> From</span><input className={input} type="date" value={query.from} max={query.to||undefined} onChange={e=>change("from",e.target.value)}/></label>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-stone-800"><span className="flex items-center gap-2"><CalendarDays size={15} aria-hidden="true"/> To</span><input className={input} type="date" value={query.to} min={query.from||undefined} onChange={e=>change("to",e.target.value)}/></label>
        <div className="flex items-end"><button className={neutral} type="button" onClick={()=>{setQuery(INITIAL_QUERY);setError("");setStatus("");}}>Reset filters</button></div>
      </div>
    </div>
    {(error||queryError)&&<p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-900" role="alert">{error||queryError}</p>}
    {status&&<p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">{status}</p>}
    {!queryError&&<>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {report.stats.map(x=><div className={panel+" flex items-center gap-3"} key={x.label}>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-800">{x.label.includes("Verified")?<FileCheck2 size={18} aria-hidden="true"/>:<FileText size={18} aria-hidden="true"/>}</span>
          <div className="min-w-0"><p className="text-xs font-semibold text-stone-600">{x.label}</p><p className="text-xl font-semibold tabular-nums text-emerald-950">{formatReportCell(x.value)}</p></div>
        </div>)}
      </div>
      <div className={panel}>
        <h3 className="text-base font-semibold text-stone-950">{report.name}</h3>
        <p className="mb-4 mt-1 text-sm leading-6 text-stone-600">{report.note}</p>
        {report.summaryRows.length>0&&<div className="mb-5"><Table key={"summary"+query.type} caption="Report totals" headers={report.summaryHeaders} rows={report.summaryRows}/></div>}
        <Table key={JSON.stringify(query)} caption={institution?"Aggregate activity records":"Activity records and evidence"} headers={report.headers} rows={report.rows}/>
      </div>
    </>}
    {institution&&data.user.role==="supervisor"&&<form onSubmit={e=>void verify(e)} className={panel}>
      <div className="flex items-center gap-2"><ShieldCheck size={20} className="text-emerald-800" aria-hidden="true"/><h3 className="font-semibold text-stone-950">Verify an individual record</h3></div>
      <p className="my-2 text-sm leading-6 text-stone-600">Verify only after reviewing the supporting evidence for this record. Verifying a farmer profile alone does not verify their records.</p>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">
        <Select label="Record to review" placeholder="Choose a record" options={reviews.map(r=>({value:r.id,label:r.date+" · "+r.activity+" · "+r.subject}))} value={review?.id??""} onValueChange={id=>{setRecordId(id);setReference("");}} required/>
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-stone-800">Evidence reference<input className={input} required minLength={3} maxLength={120} value={reference} onChange={e=>setReference(e.target.value)} placeholder="e.g. field visit reference"/></label>
      </div>
      {review&&<p className="mt-3 rounded-xl bg-emerald-50/70 p-3 text-sm text-emerald-950 [overflow-wrap:anywhere]">{reportEvidenceLabel(review)}. {review.notes||"No record notes."}</p>}
      <button type="submit" className={button+" mt-4"} disabled={busy||!review}><ShieldCheck size={17} aria-hidden="true"/>Save verification</button>
    </form>}
  </section>;
}
