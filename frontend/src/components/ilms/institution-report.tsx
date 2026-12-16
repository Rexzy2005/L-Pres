"use client";
import { useState } from "react";
import { population,type View } from "@/lib/ilms/domain";
import type { OperationsView } from "@/lib/ilms/operations";
import { Panel,type Run } from "./operations-panel";

export function InstitutionReport({data,ops,run}:{data:View;ops:OperationsView;run:Run}){
 const [exporting,setExporting]=useState(false);
 const farmers=data.users.filter(u=>u.role==="farmer");
 const rows=[
   {name:"Registered livestock farmers",value:farmers.length,explanation:"Livestock farmer accounts in the authorized area."},
   {name:"Institutionally verified farmers",value:farmers.filter(f=>ops.verified[f.id]).length,explanation:"Farmers with a recorded institutional verification reference."},
   {name:"Active livestock population",value:population(data.animals),explanation:"Active registered individuals and unidentified group stock; tagged group members are counted once."},
   {name:"Submitted health reports",value:ops.health.length,explanation:"All reports in scope, not confirmed cases or outbreaks."},
   {name:"Unresolved extension requests",value:ops.requests.filter(r=>r.state!=="Closed").length,explanation:"Support requests not resolved or closed."},
   {name:"Completed resource exchanges",value:data.exchanges.filter(r=>r.state==="Completed"&&data.listings.some(l=>l.id===r.listing&&l.resource!=="Livestock")).length,explanation:"Recorded completions only; does not indicate platform payments."},
   {name:"Active institutional livestock listings",value:data.listings.filter(l=>l.resource==="Livestock"&&l.available).length,explanation:"Published eligible listings, not completed sales."},
 ];
 async function exportCsv(){
  if(exporting)return;setExporting(true);
  try{
   if(!await run("ops.export",{}))return;
   const csv="Indicator,Count\r\n"+rows.map(r=>'"'+r.name.replace(/"/g,'""')+'",'+r.value).join("\r\n");
   const href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
   const anchor=document.createElement("a");anchor.href=href;anchor.download="ilms-institutional-indicators.csv";anchor.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
  }finally{setExporting(false)}
 }
 return <Panel title="Operational indicators" description="Aggregated data in your authorized area. No farmer names, private records or device coordinates are included in the export.">
 <div className="ilms-list">{rows.map(x=><article className="ilms-entry" key={x.name}><header><h3>{x.name}</h3><span className="ilms-tag">{x.value.toLocaleString("en-NG")}</span></header><small>{x.explanation}</small></article>)}</div>
 <div><button className="ilms-primary" type="button" onClick={()=>void exportCsv()} disabled={exporting}>{exporting?"Preparing…":"Export aggregate report"}</button></div></Panel>
}
