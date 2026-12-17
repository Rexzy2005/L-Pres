"use client";
import {useMemo,useState,type FormEvent,type ReactNode} from "react";
import Link from "next/link";
import {Building2,ClipboardList,Flag,Search,ShieldCheck,Tractor} from "lucide-react";
import {Select} from "@/components/ilms/select";
import {plateauLgas,type IlmsSession} from "@/lib/ilms-auth";
import {speciesList,type Input,type View} from "@/lib/ilms/domain";
import {complaintCategories,permissions,type StaffView} from "@/lib/ilms/staff";
import {Empty,Panel,type Run} from "./operations-panel";

const describe:Record<string,string>={"manage-accounts":"Manage institutional accounts","manage-organizations":"Approve organizations and representatives","manage-staff-permissions":"Delegate permissions"};
const small="text-xs font-medium text-slate-600";
const formValue=(e:HTMLFormElement):Input=>Object.fromEntries(Array.from(new FormData(e),([k,v])=>[k,String(v)]));
const opts=(items:readonly string[])=>items.map(v=>({value:v,label:v}));
const stateOptions=["Submitted","In review","Resolved","Dismissed"];
const time=(input:string)=>new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(new Date(input));
function ActionForm({run,action,base,children,button,className=""}:{run:Run;action:string;base?:Input;children:ReactNode;button:string;className?:string}){
 const [saving,setSaving]=useState(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(saving)return;const form=e.currentTarget;
  setSaving(true);try{if(await run(action,{...base,...formValue(form)}))form.reset();}finally{setSaving(false)}
 }
 return <form onSubmit={submit} className={"ilms-form "+className}>{children}<div><button type="submit" className="ilms-primary" disabled={saving}>{saving?"Saving…":button}</button></div></form>;
}
const SearchField=({label,value,change}:{label:string;value:string;change:(value:string)=>void})=><label className="ilms-search"><span><Search size={14} aria-hidden className="inline"/> {label}</span><input type="search" value={value} onChange={e=>change(e.target.value)} placeholder={label}/></label>;
const Summary=({icon:Icon,title,value}:{icon:typeof Tractor;title:string;value:number})=><div className="flex min-w-0 items-center gap-3 rounded-xl bg-[#edf3eb] p-3 text-[#244a35]"><Icon aria-hidden size={19} className="shrink-0"/><div><p className={small}>{title}</p><strong className="text-xl tabular-nums">{value.toLocaleString("en-NG")}</strong></div></div>;

export function StaffPanel({panel,data,staff,session,run}:{panel:"registry"|"organizations"|"complaints";data:View;staff:StaffView;session:IlmsSession;run:Run}){
 const [q,setQ]=useState("");
 const [filter,setFilter]=useState("");
 const [area,setArea]=useState("");
 const [selected,setSelected]=useState("");
 const query=q.trim().toLowerCase();
 const locations=useMemo(()=>Array.from(new Set(staff.registry.map(a=>a.area))).sort(),[staff.registry]);
 if(panel==="registry"){
  const entries=staff.registry.filter(a=>(!filter||a.species===filter)&&(!area||a.area===area)&&(!query||[a.name,a.tag,a.farm,a.area].join(" ").toLowerCase().includes(query)));
  const entry=entries.find(a=>a.id===selected);
  return <div className="ilms-stack">
   <div className="grid gap-3 sm:grid-cols-3"><Summary icon={Tractor} title="Active animals" value={entries.reduce((n,a)=>n+a.quantity,0)}/><Summary icon={Building2} title="Registered farms" value={new Set(entries.map(a=>a.farm+a.area)).size}/><Summary icon={ClipboardList} title="Registry entries" value={entries.length}/></div>
   <Panel title="Livestock registry" description="Browse registered animals and groups in your authorized jurisdiction. No private locations are shown.">
    <div className="ilms-fields"><SearchField label="Search by animal, tag or farm" value={q} change={setQ}/><Select label="Species" value={filter} onValueChange={setFilter} options={[{value:"",label:"All species"},...opts(speciesList)]}/><Select label="Jurisdiction" value={area} onValueChange={setArea} options={[{value:"",label:"All authorized areas"},...opts(locations)]}/></div>
    {entry&&<section aria-label="Selected livestock record" className="rounded-xl bg-[#edf3eb] p-4"><h3 className="font-semibold">{entry.name}</h3><p className={small}>{entry.species} · {entry.state} · {entry.farm}, {entry.area}</p><p className="mt-2 text-sm">{entry.tag?"Tag: "+entry.tag:"Group population: "+entry.quantity}{entry.group?" · Identified from a group":""}</p><button className="ilms-secondary mt-3" type="button" onClick={()=>setSelected("")}>Close record</button></section>}
    {entries.length?<ul className="ilms-list">{entries.map(a=><li className="ilms-entry" key={a.id}><header><div><h3>{a.name}</h3><small>{a.farm} · {a.area} · {a.species}</small></div><span className="ilms-tag">{a.state}</span></header><button type="button" className="ilms-secondary" onClick={()=>setSelected(a.id)}>View record</button></li>)}</ul>:<Empty>No livestock matches these filters.</Empty>}
   </Panel>
  </div>;
 }
 if(panel==="organizations"){
  const places=plateauLgas.filter(x=>!session.jurisdiction?.length||session.jurisdiction.includes(x));
  const entries=staff.organizations.filter(o=>(!filter||o.status===filter)&&(!query||(o.name+" "+o.area).toLowerCase().includes(query)));
  const reps=data.users.filter(u=>u.role==="partner").map(u=>({value:u.id,label:u.name+" · "+u.area}));
  if(!staff.mayManageOrganizations)return <Panel title="Market organizations"><Empty>You do not have permission to manage organizations.</Empty></Panel>;
  return <div className="ilms-stack">
   <Panel title="Register a market organization" description="Create an organization for review before granting any representative market access.">
    <ActionForm run={run} action="staff.organization.create" button="Submit for approval"><div className="ilms-fields"><label>Organization name<input name="name" maxLength={100} required/></label><Select name="area" label="Jurisdiction" options={opts(places)} required/></div></ActionForm>
   </Panel>
   <Panel title="Organization approvals" description="Organization and representative access are separate from account sign-in.">
    <div className="ilms-fields"><SearchField label="Find an organization" value={q} change={setQ}/><Select label="Status" value={filter} onValueChange={setFilter} options={[{value:"",label:"All statuses"},...opts(["Pending","Approved","Suspended"])]}/></div>
    {!entries.length&&<Empty>No organizations match your filters.</Empty>}<ul className="ilms-list">{entries.map(o=>{
     const memberships=staff.memberships.filter(m=>m.organization===o.id);
     return <li className="ilms-entry" key={o.id}><header><div><h3>{o.name}</h3><small>{o.area} · Updated {time(o.updatedAt)}</small></div><span className="ilms-tag">{o.status}</span></header><p>{o.reason}</p>
      <details><summary>Edit organization</summary><ActionForm run={run} action="staff.organization.edit" base={{id:o.id}} button="Save organization"><div className="ilms-fields"><label>Organization name<input name="name" defaultValue={o.name} required maxLength={100}/></label><Select label="Jurisdiction" name="area" defaultValue={o.area} options={opts(places)} required/></div></ActionForm></details>
      <details><summary>{o.status==="Approved"?"Suspend organization":"Approve organization"}</summary><ActionForm run={run} action="staff.organization.status" base={{id:o.id,status:o.status==="Approved"?"Suspended":"Approved"}} button={o.status==="Approved"?"Suspend organization":"Approve organization"}><label>Decision reason<textarea name="reason" rows={2} required maxLength={500}/></label></ActionForm></details>
      <details><summary>Manage representatives ({memberships.length})</summary><div className="mt-3 space-y-3">
        {memberships.map(m=><div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2.5" key={m.person}><div><strong>{m.name}</strong><p className={small}>{m.active?"Active membership":"Suspended membership"}</p></div><button type="button" className="ilms-secondary" disabled={!m.active&&o.status!=="Approved"} onClick={()=>void run("staff.membership",{id:o.id,person:m.person,active:String(!m.active)})}>{m.active?"Suspend membership":"Restore membership"}</button></div>)}
        {o.status==="Approved"&&reps.length>0&&<ActionForm run={run} action="staff.membership" base={{id:o.id,active:"true"}} button="Activate representative"><Select label="Representative" name="person" options={reps.filter(r=>!memberships.some(m=>m.person===r.value))} required/></ActionForm>}
        {!reps.length&&<p className={small}>No representatives are available. Use Access management to invite the authorized representative first.</p>}
      </div></details>
     </li>;
    })}</ul>
   </Panel>
  </div>;
 }
 const entries=staff.complaints.filter(c=>(!filter||c.state===filter)&&(!query||[c.subject,c.category,c.id].join(" ").toLowerCase().includes(query)));
 return <div className="ilms-stack">
  {staff.mayReview&&<div className="grid gap-3 sm:grid-cols-3"><Summary icon={Flag} title="New reports" value={staff.complaints.filter(r=>r.state==="Submitted").length}/><Summary icon={Search} title="In review" value={staff.complaints.filter(r=>r.state==="In review").length}/><Summary icon={ShieldCheck} title="Closed" value={staff.complaints.filter(r=>["Resolved","Dismissed"].includes(r.state)).length}/></div>}
  <Panel title={staff.mayReview?"Listing and exchange complaints":"Your reports"} description={staff.mayReview?"Review reports, request a participant response, and record a reasoned outcome.":"Follow the reports you submitted and respond when an officer requests more information."}>
   <div className="ilms-fields"><SearchField label="Find a report" value={q} change={setQ}/><Select label="Status" value={filter} onValueChange={setFilter} options={[{value:"",label:"All statuses"},...opts(stateOptions)]}/></div>
   {!entries.length&&<Empty>No reports match these filters.</Empty>}
   <ul className="ilms-list">{entries.map(c=><li className="ilms-entry" key={c.id}><header><div><h3>{c.subject}</h3><small>{c.category} · {time(c.openedAt)} · {c.id.slice(0,8).toUpperCase()}</small></div><span className="ilms-tag">{c.state}</span></header><p>{c.detail}</p>
    {c.replies.length>0&&<details><summary>Report history ({c.replies.length})</summary><ol>{c.replies.map((r,i)=><li key={i}><time dateTime={r.at}>{time(r.at)}</time> · {r.by===session.id?"You":r.by===c.reportBy?"Reporter":r.by===c.listedBy?"Other participant":"Review officer"}: {r.text}</li>)}</ol></details>}
    {staff.mayReview&&<Link className="ilms-secondary" href={"/workspace/"+(c.resource==="Livestock"?"market":"exchange")+"?listing="+encodeURIComponent(c.listing)}>Open reported listing</Link>}
    {["Submitted","In review"].includes(c.state)&&staff.mayReview&&<details><summary>Review report</summary><ActionForm run={run} action="staff.complaint.review" base={{id:c.id}} button="Save review"><Select label="Review outcome" name="event" options={[{value:"review",label:"Start or continue review"},{value:"request-reply",label:"Request other participant’s response"},{value:"resolved",label:"Resolve"},{value:"dismissed",label:"Dismiss"}]} required/><label>Explain the decision<textarea name="note" rows={2} maxLength={500} required/></label></ActionForm></details>}
    {["Submitted","In review"].includes(c.state)&&(c.self||c.respondent)&&<details><summary>Add a response</summary><ActionForm run={run} action="staff.complaint.reply" base={{id:c.id}} button="Send response"><label>Response<textarea name="note" rows={2} maxLength={500} required/></label></ActionForm></details>}
   </li>)}</ul>
   {!staff.mayReview&&<Link href={session.role==="market-partner"?"/workspace/market":"/workspace/exchange"} className="ilms-secondary">Return to listings</Link>}
  </Panel>
 </div>;
}

export function ExchangeReport({listing,exchange,run}:{listing:string;exchange?:string;run:Run}){
 return <details className="rounded-lg bg-amber-50 px-3 py-2"><summary className="cursor-pointer text-sm font-semibold text-amber-900"><Flag size={14} className="mr-1 inline"/> {exchange?"Report an exchange issue":"Report this listing"}</summary>
  <ActionForm run={run} action="staff.complaint.create" base={{listing,exchange:exchange??""}} className="mt-3" button="Submit report"><Select label="Reason" name="category" options={opts(complaintCategories)} required/><label>What happened?<textarea name="detail" rows={2} required maxLength={500}/></label></ActionForm>
 </details>;
}

export function PermissionGrant({staff,target,run}:{staff:StaffView;target:string;run:Run}){
 const choices=permissions.filter(x=>staff.permissions.includes(x)).map(x=>({value:x,label:describe[x]}));
 if(!choices.length)return null;
 return <details><summary>Delegate permissions</summary><div className="mt-2"><p className={small}>Delegated permissions: {(staff.delegates[target]??[]).map(x=>describe[x]??x).join(", ")||"None"}</p>
  <ActionForm run={run} action="staff.permissions" base={{id:target}} button="Save delegation"><Select label="Permission" name="permission" options={choices} required/><Select label="Access" name="active" options={[{value:"true",label:"Grant permission"},{value:"false",label:"Revoke delegation"}]} required/></ActionForm></div></details>;
}
