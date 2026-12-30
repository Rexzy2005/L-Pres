"use client";

import {useEffect,useState} from "react";
import Link from "next/link";
import {live,liveDownload,liveUpload} from "@/lib/ilms-live-client";
import type { DomainActor } from "@/lib/ilms-roles";
import {AccountId,action,Choice,District,formatDate,HForm,History,HPanel,isoDate,NoRows,Note,optional,Pager,Result,titleCase,txt,useRemote,type HistoryEvent,type Page} from "./health-common";

type Animal={id:string;name:string;species:string;kind:string};
type Case={
 id:string;report_id:string;farmer_id:string;animal_id:string;district:string;locality?:string|null;
 symptoms:string;affected_count:number;mortality_count:number;onset_at:string;urgency:string;description?:string|null;
 risk_flags?:{code:string;source?:string;observed?:number|string;threshold?:number}[];attachment_ids?:string[];
 status:string;clinical_status:string;verified_by?:string|null;officer_id?:string|null;extension_id?:string|null;
 observation?:string|null;outcome?:string|null;created_at:string;history?:HistoryEvent[];
};
type Vet={id:string;name:string;district:string;practice:string;public_contact:string;status:string;credential_reference?:string;review_note?:string};
type Attachment={id:string;filename:string};
const uuid=/^[0-9a-f-]{36}$/i;

export function CaseWorkspace({actor}:{actor:DomainActor}){
 const [revision,refresh]=useState(0),[offset,page]=useState(0),[selected,select]=useState<string|null>(null);
 const role=actor.role, farmer=role==="farmer";
 const animals=useRemote<Animal[]>(farmer?"/animals?status=active&limit=100":null);
 const cases=useRemote<Page<Case>>("/health/cases?limit=25&offset="+offset,revision);
 const detail=useRemote<Case>(selected?"/health/cases/"+selected:null,revision);
 useEffect(()=>{
  const open=()=>{const hash=location.hash.replace(/^#case-/,"");if(uuid.test(hash))select(hash);};
  open();window.addEventListener("hashchange",open);return()=>window.removeEventListener("hashchange",open);
 },[]);
 const reload=()=>refresh(x=>x+1);
 return <div className="ilms-stack">
  {farmer&&<HPanel heading="Report illness" description="Record what you observed. Only authorized veterinary staff can verify a case.">
    <Result query={animals}>{rows=>rows.length===0?<NoRows>No active livestock are registered. <Link href="/workspace/livestock">Open livestock records</Link>.</NoRows>:
     <HForm label="Submit health report" clear onComplete={reload} onSend={async form=>{
       const response=await live<Case>("/health/reports",{method:"POST",data:{
         animal_id:txt(form,"animal_id"),symptoms:txt(form,"symptoms"),affected_count:Number(txt(form,"affected_count")),
         mortality_count:Number(txt(form,"mortality_count")||0),onset_at:isoDate(form,"onset_at"),urgency:txt(form,"urgency"),
         description:optional(form,"description"),
       }});
       select(response.id);
      }}>
      <Choice name="animal_id" label="Animal or group" options={rows.map(x=>({value:x.id,label:x.name+" · "+titleCase(x.species)}))}/>
      <label>Observed symptoms<textarea name="symptoms" minLength={3} maxLength={1200} rows={3} required/></label>
      <div className="ilms-fields"><label>Number affected<input name="affected_count" type="number" min={1} max={1000000} required/></label>
      <label>Number of deaths<input name="mortality_count" type="number" min={0} max={1000000} defaultValue="0"/></label>
      <label>Approximate onset (local time)<input type="datetime-local" name="onset_at" required/></label>
      <Choice name="urgency" label="Reported urgency" values={["routine","urgent","critical"]} defaultValue="routine"/></div>
      <Note name="description" label="Additional observations (optional)" required={false}/>
      </HForm>}
    </Result>
  </HPanel>}
  {role==="health"&&<details className="ilms-card"><summary>Configure case review flags</summary>
    <HForm label="Save thresholds" onSend={form=>action("/health/risk-rules/"+encodeURIComponent(txt(form,"district")),{
      affected_threshold:Number(txt(form,"affected")),mortality_threshold:Number(txt(form,"mortality"))},"PUT")}>
      <District district={actor.lga}/><div className="ilms-fields">
      <label>Affected count threshold<input name="affected" type="number" min={1} max={1000000} required/></label>
      <label>Reported mortality threshold<input name="mortality" type="number" min={1} max={1000000} required/></label></div>
      <p className="ilms-muted">These flags prioritize review and do not establish a diagnosis.</p>
    </HForm></details>}
  {selected&&<HPanel heading="Case details">
    <button type="button" className="ilms-secondary" onClick={()=>select(null)}>Back to results</button>
    <Result query={detail}>{row=><CaseDetail caseItem={row} actor={actor} onComplete={reload}/>}</Result>
  </HPanel>}
  <HPanel heading={farmer?"Your health reports":"Health case queue"}><Result query={cases}>{response=>
   <>{response.items.length===0&&<NoRows>No cases found.</NoRows>}
   <div className="ilms-list">{response.items.map(row=><article className="ilms-entry" key={row.id} id={"case-"+row.id}>
    <header><div><h3>{row.symptoms}</h3><small>{row.district} · {formatDate(row.created_at)}</small></div><span className="ilms-tag">{titleCase(row.status)}</span></header>
    <small>Reference {row.id}</small>
    <button type="button" className="ilms-secondary" onClick={()=>select(row.id)}>View case</button>
   </article>)}</div><Pager offset={offset} onPage={page} count={response.items.length}/></>}</Result></HPanel>
 </div>;
}

function CaseDetail({caseItem:row,actor,onComplete}:{caseItem:Case;actor:DomainActor;onComplete:()=>void}){
 const [attachmentsError,setAttachmentsError]=useState("");
 const assigned=row.officer_id===actor.id, owner=row.farmer_id===actor.id, worker=row.extension_id===actor.id;
 const canHandle=actor.role==="health"&&assigned;
 const canAssign=actor.role==="supervisor"||actor.role==="health"&&(assigned||!row.officer_id);
 const options=canHandle?["request_information","assess","verify","refer","resolve"]:
   actor.role==="extension"&&worker?["field_observation"]:actor.role==="farmer"&&owner&&row.status==="awaiting_information"?["respond"]:[];
 const [selectedAction,setSelectedAction]=useState(options[0]??"");
 const currentAction=options.includes(selectedAction)?selectedAction:options[0];
 const route="/health/cases/"+row.id;
 const files=useRemote<Page<Attachment>>(owner||assigned||worker?"/files?resource_type=health_case&resource_id="+row.id+ "&limit=25":null,(row.attachment_ids??[]).length);
 return <div className="ilms-stack" key={row.id}>
  <article className="ilms-entry"><header><h3>Reported observations</h3><span className="ilms-tag">{titleCase(row.status)}</span></header>
   <p>{row.symptoms}</p>{row.description&&<p>{row.description}</p>}
   <p>{row.affected_count} affected · {row.mortality_count} reported deaths · {titleCase(row.urgency)}</p>
   <small>{row.locality&&row.locality+" · "}{row.district} · Onset {formatDate(row.onset_at)}</small>
   <p>Professional status: <strong>{titleCase(row.clinical_status)}</strong></p>
   {row.risk_flags?.length?<p className="ilms-warn">Priority markers: {row.risk_flags.map(x=>titleCase(x.code)).join(", ")}. These are not a diagnosis.</p>:null}
   {row.observation&&<p><strong>Officer observation: </strong>{row.observation}</p>}
   {row.outcome&&<p><strong>Case outcome: </strong>{row.outcome}</p>}
  </article>
  {actor.role==="health"&&row.status==="submitted"&&(!row.officer_id||assigned)&&<HForm label="Start case review" onSend={()=>action(route+"/actions",{action:"review"})} onComplete={onComplete}/>}
  {canAssign&&row.status!=="resolved"&&<details className="ilms-entry"><summary>Assign to an authorized health officer</summary>
   <HForm label="Assign officer" onComplete={onComplete} onSend={f=>action(route+"/actions",{action:"assign",assignee_id:txt(f,"assignee_id"),note:optional(f,"note")})}>
    <AccountId name="assignee_id" label="Health officer account ID"/><Note required={false}/>
   </HForm></details>}
  {row.status!=="resolved"&&currentAction&&<HForm label="Record case action" onComplete={onComplete} onSend={f=>action(route+"/actions",{
      action:txt(f,"action"),note:txt(f,"note"),assignee_id:optional(f,"assignee_id"),referral_id:optional(f,"referral_id")})}>
    <SelectForAction value={currentAction} options={options} onChange={setSelectedAction}/>
    {currentAction==="refer"&&<div className="ilms-fields"><AccountId name="assignee_id" label="Extension worker account ID (optional)" required={false}/><AccountId name="referral_id" label="Approved veterinary directory ID (optional)" required={false}/></div>}
    {currentAction==="verify"&&<p className="ilms-warn">Verification requires an independently approved veterinary credential and the officer’s professional assessment.</p>}
    <Note/>
   </HForm>}
  {owner&&row.status!=="resolved"&&<details className="ilms-entry"><summary>Add supporting evidence</summary>
    <HForm label="Upload evidence" clear onComplete={onComplete} onSend={async f=>{
     const file=f.get("evidence");
     if(!(file instanceof File)||!file.size)throw Error("Select a file.");
     if(file.size>4*1024*1024)throw Error("Choose a file under 4 MB.");
     if((row.attachment_ids??[]).length>=5)throw Error("This report already has five attachments.");
     const saved=await liveUpload<Attachment>(file,"health_case",row.id);
     try{await action(route+"/attachments",{attachment_ids:Array.from(new Set([...(row.attachment_ids??[]),saved.id]))},"PUT");}
     catch{files.retry();throw Error("The file was uploaded, but could not be linked to the report. Check the evidence list or contact support before uploading again.");}
     files.retry();
    }}><label>Photo or PDF<input type="file" name="evidence" accept="image/jpeg,image/png,image/webp,application/pdf" required/></label></HForm>
  </details>}
  {(owner||assigned||worker)&&<HPanel heading="Private evidence">
   <Result query={files}>{result=>result.items.length===0?<NoRows>No attachments.</NoRows>:<ul>{result.items.map(file=><li key={file.id}>
     <button type="button" className="ilms-secondary" onClick={()=>{setAttachmentsError("");void liveDownload("/files/"+file.id+"/download",file.filename).catch((error:unknown)=>setAttachmentsError(error instanceof Error?error.message:"Could not download the file."));}}>{file.filename}</button>
    </li>)}</ul>}</Result>{attachmentsError&&<p role="alert">{attachmentsError}</p>}
  </HPanel>}
  <HPanel heading="Case history"><History entries={row.history}/></HPanel>
 </div>;
}

import {Select} from "@/components/ilms/select";
function SelectForAction({options,value,onChange}:{options:string[];value:string;onChange:(s:string)=>void}){
 return <Select name="action" label="Case action" value={value} onValueChange={onChange} required options={options.map(value=>({value,label:titleCase(value)}))}/>;
}

export function VeterinaryDirectory({actor}:{actor:DomainActor}){
 const [version,setVersion]=useState(0),[offset,page]=useState(0);
 const result=useRemote<Page<Vet>>("/health/veterinary-directory?limit=25&offset="+offset,version);
 const refresh=()=>setVersion(x=>x+1);
 return <div className="ilms-stack">
  {actor.role==="health"&&<HPanel heading="Submit a veterinarian for review" description="A supervisor must independently check credentials and approve the public contact.">
   <HForm label="Submit verification request" onComplete={refresh} clear onSend={f=>action("/health/veterinary-directory",{
    district:txt(f,"district"),name:txt(f,"name"),practice:txt(f,"practice"),credential_reference:txt(f,"credential"),
    public_contact:txt(f,"contact"),user_id:optional(f,"user_id"),
   })}>
    <District district={actor.lga}/><div className="ilms-fields"><label>Professional name<input name="name" minLength={3} maxLength={160} required/></label>
    <label>Practice name<input name="practice" minLength={3} maxLength={160} required/></label>
    <label>Credential reference<input name="credential" minLength={3} maxLength={200} required/></label>
    <label>Approved public contact<input name="contact" minLength={3} maxLength={180} required/></label>
    <AccountId name="user_id" label="Professional’s ILMS account ID (optional)" required={false}/></div>
   </HForm></HPanel>}
  <HPanel heading={actor.role==="supervisor"?"Veterinary credential review":"Veterinary directory"} description="The directory does not provide diagnosis or dispatch.">
   <Result query={result}>{data=><>{data.items.length===0&&<NoRows>No directory entries found.</NoRows>}
    <div className="ilms-list">{data.items.map(row=><article className="ilms-entry" key={row.id}><header><h3>{row.name}</h3><span className="ilms-tag">{titleCase(row.status)}</span></header>
     <p>{row.practice} · {row.district}</p>{row.status==="approved"&&<p>Contact: {row.public_contact}</p>}
     <small>Directory ID: {row.id}</small>{row.credential_reference&&<p>Credential reference: {row.credential_reference}</p>}{row.review_note&&<p>{row.review_note}</p>}
     {actor.role==="supervisor"&&["pending","approved"].includes(row.status)&&<HForm label="Record credential decision" onComplete={refresh} onSend={f=>action("/health/veterinary-directory/"+row.id+"/review",{decision:txt(f,"decision"),reason:txt(f,"reason")})}>
      <Choice name="decision" label="Credential decision" values={row.status==="pending"?["approved","declined"]:["revoked"]}/><Note name="reason" label="Independent review note" max={1000}/>
     </HForm>}
    </article>)}</div><Pager offset={offset} onPage={page} count={data.items.length}/></>}</Result>
  </HPanel>
 </div>;
}
