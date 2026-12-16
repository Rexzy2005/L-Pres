"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { Bell, CalendarDays, CircleHelp, ClipboardList, Mail, Send, ShieldCheck, Stethoscope, Users } from "lucide-react";
import type { ConversationView } from "@/lib/ilms/communications";
import { type Input,type View,roles,speciesList } from "@/lib/ilms/domain";
import { type OperationsView,assistanceCategories,noticeSeverity } from "@/lib/ilms/operations";
export type Run=(action:string,input:Input)=>Promise<boolean>;
const today=()=>new Date().toISOString().slice(0,10);
const display=(x:string)=>x?new Intl.DateTimeFormat("en-NG",{dateStyle:"medium",timeZone:"Africa/Lagos"}).format(new Date(x)):"Not recorded";
export const Empty=({children}:{children:ReactNode})=><p className="ilms-empty">{children}</p>;
export function Panel({title,children,description}:{title:string;children:ReactNode;description?:string}){return <section className="ilms-card"><header className="ilms-cardhead"><h2>{title}</h2>{description&&<p>{description}</p>}</header>{children}</section>}
function Choice({label,name,options,blank=true}:{label:string;name:string;options:{value:string;label:string}[];blank?:boolean}){return <label>{label}<select name={name} required>{blank&&<option value="">Select {label.toLowerCase()}</option>}{options.map(x=><option key={x.value} value={x.value}>{x.label}</option>)}</select></label>}
const simple=(options:readonly string[])=>options.map(x=>({value:x,label:x}));
function Form({run,action,base={},children,submit,reset=false}:{run:Run;action:string;base?:Input;children:ReactNode;submit:string;reset?:boolean}){
 const [busy,setBusy]=useState(false);
 async function handle(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy)return;const element=e.currentTarget;const value=Object.fromEntries(Array.from(new FormData(element),([k,v])=>[k,String(v)]));setBusy(true);try{if(await run(action,{...base,...value})&&reset)element.reset()}finally{setBusy(false)}}
 return <form className="ilms-form" onSubmit={handle}>{children}<div><button className="ilms-primary" disabled={busy} type="submit">{busy?"Saving…":submit}</button></div></form>
}
const note=(label="Notes")=><label>{label}<textarea name="note" maxLength={1000} required rows={3}/></label>;
export function HealthPanel({data,ops,run}:{data:View;ops:OperationsView;run:Run}){
 const role=data.user.role,isFarmer=role==="farmer";
 const [term,setTerm]=useState("");
 const workers=data.users.filter(x=>x.role==="extension"&&x.area===data.user.area).map(x=>({value:x.id,label:x.name}));
 const list=ops.health.filter(c=>(c.detail+" "+c.stage+" "+c.id).toLowerCase().includes(term.toLowerCase()));
 const reminders=data.records.filter(r=>r.owner===data.user.id&&r.kind==="Vaccination"&&r.due).sort((a,b)=>(a.due??"").localeCompare(b.due??""));
 return <div className="ilms-stack">
 {isFarmer&&<Panel title="Report illness" description="Record what you observed. An animal health officer can review your report.">
 <Form run={run} action="ops.report" submit="Submit health report" reset>
 <Choice name="animal" label="Animal or group" options={data.animals.filter(a=>a.owner===data.user.id&&a.state==="active").map(a=>({value:a.id,label:a.name}))}/>
 <label>Observed symptoms<textarea required name="detail" maxLength={500} rows={3}/></label>
 <div className="ilms-fields"><label>Number affected<input name="affected" type="number" min={1} required/></label><label>Deaths<input name="deaths" type="number" min={0} defaultValue={0}/></label><label>Onset date<input name="onset" type="date" max={today()} defaultValue={today()} required/></label><Choice name="severity" label="Observed severity" options={simple(["Routine","Urgent"])} blank={false}/></div>
 </Form></Panel>}
 <Panel title={isFarmer?"Your health reports":"Health case queue"}>
 <label className="ilms-search">Find a health report<input type="search" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search by symptoms, status or reference"/></label>
 {list.length===0&&<Empty>No health reports to show.</Empty>}
 <div className="ilms-list">{list.map(c=><article key={c.id} id={"case-"+c.id} className="ilms-entry"><header><div><h3>{data.animals.find(a=>a.id===c.animal)?.name??"Livestock health report"}</h3><small>Reference {c.id.slice(0,8).toUpperCase()}</small></div><span className="ilms-tag">{c.stage}</span></header>
 <p>{c.detail}</p>{c.info&&<small>{c.info.affected} affected · {c.info.deaths} deaths · Onset {display(c.info.onset)}</small>}
 {c.priority&&<p className="ilms-warn">Priority review requested. This is not a confirmed diagnosis.</p>}
 {c.verification&&<p><strong>Assessment:</strong> {c.verification}</p>}
 {c.info?.history.length? <details><summary>Case history ({c.info.history.length})</summary><ol>{c.info.history.map((h,i)=><li key={i}>{display(h.at)} · {h.event}{h.note&&": "+h.note}</li>)}</ol></details>:null}
 {role==="health"&&c.stage==="Submitted"&&<button className="ilms-primary" type="button" onClick={()=>void run("ops.health",{id:c.id,event:"Start review"})}>Start review</button>}
 {role==="health"&&["In review","Referred"].includes(c.stage)&&<details><summary>Review or refer this case</summary><Form run={run} action="ops.health" base={{id:c.id}} submit="Save case update" reset><Choice name="event" label="Case action" options={simple(["Information requested","Professional assessment","Refer to extension","Close report"])}/><label>Extension worker (for referral)<select name="worker"><option value="">Select worker</option>{workers.map(w=><option key={w.value} value={w.value}>{w.label}</option>)}</select></label>{note("Case note")}</Form></details>}
 {role==="extension"&&c.stage!=="Closed"&&<details><summary>Record field observation</summary><Form run={run} action="ops.health" base={{id:c.id,event:"Field observation"}} submit="Save observation" reset>{note("Field observation")}</Form></details>}
 {isFarmer&&c.stage!=="Closed"&&c.info?.history.some(h=>h.event==="Information requested")&&<details><summary>Respond to information request</summary><Form run={run} action="ops.health" base={{id:c.id,event:"Farmer response"}} submit="Send response" reset>{note("Additional information")}</Form></details>}
 </article>)}</div></Panel>
 {isFarmer&&<Panel title="Vaccination follow-ups" description="Based on due dates recorded for your livestock.">{reminders.length?reminders.map(r=><p key={r.id}><CalendarDays size={15} aria-hidden/> {data.animals.find(a=>a.id===r.animal)?.name??"Livestock"} · {display(r.due??"")} {r.due&&r.due<today()&&<span className="ilms-tag">Overdue</span>}</p>):<Empty>No vaccination follow-ups are due.</Empty>}</Panel>}
 {role==="health"&&ops.risk&&<Panel title="Priority review rules" description="These thresholds flag reports for professional review. They do not diagnose illness."><Form run={run} action="ops.risk" submit="Save review rules"><div className="ilms-fields"><label>Number affected<input name="affected" type="number" min={1} required defaultValue={ops.risk.affected}/></label><label>Reported deaths<input name="mortality" type="number" min={1} required defaultValue={ops.risk.mortality}/></label></div></Form></Panel>}
 </div>
}
export function AdvisoryPanel({data,ops,run}:{data:View;ops:OperationsView;run:Run}){
 const role=data.user.role,staff=role==="health"||role==="supervisor";
 return <div className="ilms-stack">{staff&&<Panel title={role==="health"?"Draft a disease advisory":"Draft an announcement"}>
 <Form run={run} action="ops.draft" base={{kind:role==="health"?"advisory":"announcement"}} submit="Save draft" reset>
 <label>Title<input name="title" required maxLength={120}/></label><label>Description<textarea name="detail" maxLength={1000} rows={3} required/></label>
 <label>Official source<input name="source" maxLength={180} required/></label><label>Recommended action<textarea name="guidance" rows={2} required maxLength={1000}/></label>
 <div className="ilms-fields"><Choice label="Target location" name="area" options={simple(role==="supervisor"?[data.user.area,"All"]:[data.user.area])} blank={false}/><Choice label="Species" name="species" options={simple(["All",...speciesList])} blank={false}/><Choice label="Severity" name="severity" options={simple(noticeSeverity)} blank={false}/><label>Valid through (optional)<input name="expiry" type="date" min={today()}/></label></div>
 </Form></Panel>}
 <Panel title="Advisories and announcements">{!ops.notices.length&&<Empty>No advisories or announcements to show.</Empty>}<div className="ilms-list">{ops.notices.map(n=><article className="ilms-entry" key={n.id}><header><h3>{n.title}</h3><span className="ilms-tag">{staff||n.info.state==="Withdrawn"?n.info.state:n.info.severity}</span></header><p>{n.text}</p><p><strong>Recommended action:</strong> {n.info.action}</p><small>{n.source} · {n.area==="All"?"All areas":n.area} · {n.species==="All"?"All species":n.species}{n.info.expiry&&" · Valid through "+display(n.info.expiry)}</small>
 {n.info.approvals.find(h=>h.event==="Publish")&&<p>Published {display(n.info.approvals.find(h=>h.event==="Publish")!.at)}</p>}
 {n.audience!==undefined&&n.info.state==="Published"&&<p>{n.audience} in-app recipients · {n.acknowledgedCount} acknowledged</p>}
 {!staff&&n.info.state==="Published"&&(n.acknowledged?<p>Acknowledged</p>:<button type="button" className="ilms-primary" onClick={()=>void run("ops.notice",{id:n.id,event:"Acknowledge"})}>Acknowledge</button>)}
 {role==="supervisor"&&["Draft","Approved"].includes(n.info.state)&&<button type="button" className="ilms-primary" onClick={()=>void run("ops.notice",{id:n.id,event:n.info.state==="Draft"?"Approve":"Publish"})}>{n.info.state==="Draft"?"Approve notice":"Publish notice"}</button>}
 {role==="supervisor"&&n.info.state==="Published"&&<details><summary>Withdraw notice</summary><Form run={run} action="ops.notice" base={{id:n.id,event:"Withdraw"}} submit="Withdraw notice">{note("Reason for withdrawal")}</Form></details>}
 </article>)}</div></Panel></div>
}
export function ExtensionPanel({data,ops,run}:{data:View;ops:OperationsView;run:Run}){
 const role=data.user.role,farmer=role==="farmer"||role==="crop";
 const workers=data.users.filter(x=>x.role==="extension"&&x.area===data.user.area).map(x=>({value:x.id,label:x.name}));
 const farms=data.users.filter(x=>x.role==="farmer"&&x.area===data.user.area&&(role!=="extension"||ops.assignments[x.id]===data.user.id));
 const [q,setQ]=useState("");
 return <div className="ilms-stack">{farmer&&<Panel title="Request assistance" description={ops.assigned?"Assigned officer: "+ops.assigned:"The extension team will route your request."}><Form run={run} action="ops.support" submit="Send request" reset><Choice label="Category" name="category" options={simple(assistanceCategories)}/><label>How can we help?<textarea name="detail" rows={3} required maxLength={1000}/></label></Form><div className="ilms-actions"><Link href="/workspace/messages">Messages</Link>{role==="farmer"&&<Link href="/workspace/health">Report illness</Link>}</div></Panel>}
 {["coordinator","extension","supervisor"].includes(role)&&<Panel title={role==="extension"?"Assigned farmers":"Farmers and assignments"}><label className="ilms-search">Find a farmer<input value={q} onChange={e=>setQ(e.target.value)} type="search" placeholder="Search name or farm"/></label>
 {!farms.length&&<Empty>No farmers in your current assignment.</Empty>}
 <div className="ilms-list">{farms.filter(f=>(f.name+" "+f.farm).toLowerCase().includes(q.toLowerCase())).map(f=><article key={f.id} className="ilms-entry"><header><div><h3>{f.name}</h3><small>{f.farm} · {f.area}</small></div>{ops.verified[f.id]&&<span className="ilms-tag">Verified</span>}</header>
 {role==="supervisor"&&<details><summary>Record institutional verification</summary><Form run={run} action="ops.verify" base={{id:f.id}} submit="Save verification">{note("Verification reference")}</Form></details>}
 {role==="coordinator"&&<details><summary>Assign extension worker</summary><Form run={run} action="assign" base={{farmer:f.id}} submit="Save assignment"><Choice label="Worker" name="worker" options={workers}/></Form></details>}
 {role==="extension"&&<details><summary>Assist with recording livestock</summary><Form run={run} action="ops.assist" base={{farmer:f.id,kind:"animal",mode:"Group"}} submit="Register group" reset><label>Group name<input name="name" required/></label><Choice label="Species" name="species" options={simple(speciesList)}/><label>Animal count<input name="quantity" type="number" min={1} required/></label></Form><Form run={run} action="ops.assist" base={{farmer:f.id,kind:"record"}} submit="Save assisted observation" reset><Choice name="animal" label="Animal or group" options={data.animals.filter(a=>a.owner===f.id&&a.state==="active").map(a=>({value:a.id,label:a.name}))}/><Choice label="Record kind" name="activityKind" options={simple(["Production","Vaccination","Medication"])}/><label>Quantity<input name="quantity" type="number" min={1} required/></label>{note("Observation")}</Form></details>}
 </article>)}</div></Panel>}
 <Panel title={farmer?"Your support requests":"Support and field visits"}>{!ops.requests.length&&<Empty>No support requests to show.</Empty>}<div className="ilms-list">{ops.requests.map(r=><article key={r.id} id={"request-"+r.id} className="ilms-entry"><header><h3>{r.info?.category??"Assistance request"}</h3><span className="ilms-tag">{r.info?.stage??r.state}</span></header><p>{r.detail}</p>{r.info?.due&&<small>Scheduled visit: {display(r.info.due)}</small>}{r.note&&<p>{r.note}</p>}
 {r.info?.history.length?<details><summary>Request history</summary><ol>{r.info.history.map((h,i)=><li key={i}>{display(h.at)} · {h.event}{h.note&&": "+h.note}</li>)}</ol></details>:null}
 {farmer&&r.info?.stage==="Awaiting farmer response"&&<Form run={run} action="ops.request" base={{id:r.id,event:"Reply"}} submit="Send reply" reset>{note("Reply")}</Form>}
 {["extension","coordinator"].includes(role)&&r.info?.stage!=="Closed"&&<details><summary>Manage request</summary><Form run={run} action="ops.request" base={{id:r.id}} submit="Save update" reset><Choice label="Next action" name="event" options={simple(r.info?.stage==="Resolved"?["Closed"]:[...(role==="coordinator"?["Assign"]:[]),"In progress","Schedule visit","Awaiting farmer response","Referred","Resolved"])}/>{role==="coordinator"&&<label>Worker (for assignment)<select name="worker"><option value="">Select worker</option>{workers.map(w=><option key={w.value} value={w.value}>{w.label}</option>)}</select></label>}<label>Visit date (if scheduling)<input name="due" type="date" min={today()}/></label>{note("Update notes")}</Form></details>}
 </article>)}</div></Panel></div>
}
export function MessagesPanel({data,conversations,run}:{data:View;conversations:ConversationView;run:Run}){
 const [selected,setSelected]=useState("");
 const active=conversations.find(c=>c.id===selected)??conversations[0];
 return <Panel title="Conversations">{!active?<Empty>Contacts appear when you have an assignment, report or exchange request.</Empty>:<div className="ilms-chat"><label>Conversation<select value={active.id} onChange={e=>setSelected(e.target.value)}>{conversations.map(c=><option key={c.id} value={c.id}>{c.title} · {c.person}{c.unread?" ("+c.unread+" unread)":""}</option>)}</select></label>
 <div className="ilms-actions">{active.href&&<Link href={active.href}>Open related activity</Link>}{active.unread>0&&<button type="button" className="ilms-secondary" onClick={()=>void run("conversation.read",{context:active.id})}>Mark messages as read</button>}</div>
 <div className="ilms-messages" aria-label="Message history">{!active.messages.length&&<Empty>No messages yet.</Empty>}{active.messages.map(m=><p key={m.id} className={m.from===data.user.id?"sent":""}><small>{m.from===data.user.id?"You":active.person} · {new Date(m.at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</small>{m.text}</p>)}</div>
 {active.open?<Form key={active.id} run={run} action="conversation.send" base={{context:active.id}} submit="Send message" reset><label>Message<textarea name="detail" required maxLength={500} rows={2}/></label></Form>:<Empty>This conversation is preserved in your history.</Empty>}</div>}</Panel>
}
export function NotificationsPanel({data,run}:{data:View;run:Run}){
 return <Panel title="Activity notifications">{!data.notifications.length&&<Empty>You’re all caught up.</Empty>}<div className="ilms-list">{data.notifications.map(n=><article className="ilms-entry" key={n.id}><header><p>{n.text}</p><small>{display(n.at)}</small></header>{n.link&&<Link href={n.link}>Open activity</Link>}{!n.read&&<button type="button" className="ilms-secondary" onClick={()=>void run("read",{id:n.id})}>Mark as read</button>}</article>)}</div></Panel>
}
export function overviewRows(data:View,ops:OperationsView){
 if(data.user.role==="farmer")return [{title:"Livestock",count:data.animals.filter(a=>a.owner===data.user.id&&a.state==="active").reduce((n,a)=>n+(a.tag?1:a.untagged),0),icon:ClipboardList,href:"livestock"},{title:"Unresolved health reports",count:ops.health.filter(c=>c.stage!=="Closed").length,icon:Stethoscope,href:"health"},{title:"Assistance requests",count:ops.requests.filter(c=>c.state!=="Closed").length,icon:CircleHelp,href:"support"}];
 if(data.user.role==="crop")return [{title:"Your active listings",count:data.listings.filter(l=>l.available&&l.owner===data.user.id).length,icon:ClipboardList,href:"exchange"},{title:"Exchange requests",count:data.exchanges.length,icon:Mail,href:"exchange"}];
 if(data.user.role==="extension"||data.user.role==="coordinator")return [{title:"Assigned farmers",count:Object.keys(ops.assignments).length,icon:Users,href:"support"},{title:"Open requests",count:ops.requests.filter(c=>c.state!=="Closed").length,icon:CircleHelp,href:"support"},{title:"Scheduled visits",count:ops.requests.filter(c=>c.info?.due&&c.state!=="Closed").length,icon:CalendarDays,href:"support"}];
 if(data.user.role==="health"||data.user.role==="supervisor")return [{title:"Cases awaiting review",count:ops.health.filter(c=>c.stage==="Submitted").length,icon:Stethoscope,href:"health"},{title:"Priority reports",count:ops.health.filter(c=>c.priority&&c.stage!=="Closed").length,icon:Bell,href:"health"},{title:"Published advisories",count:ops.notices.filter(n=>n.info.state==="Published").length,icon:Send,href:"advisories"}];
 if(data.user.role==="security")return [{title:"Open incidents",count:data.incidents.filter(i=>i.state==="Open").length,icon:ShieldCheck,href:"tracking"},{title:"Authorized devices",count:data.devices.length,icon:ClipboardList,href:"tracking"}];
 if(data.user.role==="value")return [{title:"Available livestock",count:data.listings.filter(i=>i.resource==="Livestock"&&i.available).length,icon:ClipboardList,href:"market"},{title:"Exchange requests",count:data.exchanges.length,icon:Mail,href:"exchange"}];
 return [{title:"Active accounts",count:data.users.filter(u=>u.enabled).length,icon:Users,href:"access"},{title:"Audit entries",count:data.audit.length,icon:ClipboardList,href:"access"}];
}
