"use client";
import { useEffect,useState,type FormEvent } from "react";
import { ilmsAuth,ilmsRoleName,plateauLgas,type IlmsDomainRole,type IlmsSession,type InstitutionalRole } from "@/lib/ilms-auth";
import { type View,roles } from "@/lib/ilms/domain";
import { workspaceService } from "@/lib/ilms/workspace-service";
import { Panel,Empty } from "./operations-panel";

export function AccessPanel({data,session}:{data:View;session:IlmsSession}){
 const [accounts,setAccounts]=useState<(IlmsSession&{active:boolean})[]>([]);
 const [code,setCode]=useState("");
 const [error,setError]=useState("");
 const [role,setRole]=useState<InstitutionalRole>("market-partner");
 const [busy,setBusy]=useState(false);
 const [term,setTerm]=useState("");
 const can=session.domainRole==="admin"&&session.permissions?.includes("manage-accounts");
 useEffect(()=>{if(can)void ilmsAuth.listAccounts().then(setAccounts).catch(e=>setError(String(e.message??e)))},[can]);
 async function invite(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!can||busy)return;const form=e.currentTarget,f=new FormData(form);
  const domainRole=role==="lpres-admin"?String(f.get("domainRole")) as IlmsDomainRole:undefined;
  setBusy(true);setError("");setCode("");
  try{const value=await ilmsAuth.invite({phone:String(f.get("phone")),organization:String(f.get("organization")),role,domainRole,permissions:[],jurisdiction:[String(f.get("jurisdiction"))]});setCode(value.code);await workspaceService.auditAccess("Issued invitation for "+role);form.reset()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function toggle(account:IlmsSession&{active:boolean}){
  if(busy)return;setBusy(true);setError("");
  try{await ilmsAuth.setAccountActive(account.id,!account.active);await workspaceService.auditAccess((account.active?"Suspended ":"Activated ")+account.id);setAccounts(await ilmsAuth.listAccounts())}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function updateScope(event:FormEvent<HTMLFormElement>,account:IlmsSession){
  event.preventDefault();if(busy)return;
  const details=new FormData(event.currentTarget);
  setBusy(true);setError("");
  try{await ilmsAuth.updateManagedScope(account.id,String(details.get("area")),account.role==="lpres-admin"?String(details.get("role")) as IlmsDomainRole:undefined);await workspaceService.auditAccess("Updated institutional assignment for "+account.id);setAccounts(await ilmsAuth.listAccounts());}
  catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <div className="ilms-stack">{error&&<p role="alert" className="ilms-warn">{error}</p>}{can&&<><Panel title="Invite an authorized account" description="Issue an invitation only after confirming the organization and the representative’s approved scope.">
 <form onSubmit={invite} className="ilms-form">
 <div className="ilms-fields"><label>Phone number<input name="phone" type="tel" required/></label><label>Organization<input name="organization" required maxLength={100}/></label><label>Workspace<select value={role} onChange={e=>setRole(e.target.value as InstitutionalRole)}><option value="market-partner">Market partner</option><option value="extension-worker">Extension worker</option><option value="lpres-admin">L-PRES staff</option></select></label><label>Jurisdiction<select name="jurisdiction" required>{plateauLgas.filter(x=>!session.jurisdiction?.length||session.jurisdiction.includes(x)).map(x=><option key={x}>{x}</option>)}</select></label>{role==="lpres-admin"&&<label>Staff assignment<select name="domainRole" required>{(["health","supervisor","value","coordinator","security"] as const).map(r=><option value={r} key={r}>{roles[r]}</option>)}</select></label>}</div>
 <div><button className="ilms-primary" disabled={busy}>Issue invitation</button></div>
 </form>{code&&<p role="status"><strong>Invitation code:</strong> <code>{code}</code>. Share it privately with the authorized recipient.</p>}</Panel>
 <Panel title="Account access"><label className="ilms-search">Find an account<input type="search" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search name or organization"/></label>{accounts.length===0&&<Empty>No accounts in your scope.</Empty>}<div className="ilms-list">{accounts.filter(u=>(u.fullName+" "+(u.organization??"")).toLowerCase().includes(term.toLowerCase())).map(u=><article className="ilms-entry" key={u.id}><header><div><h3>{u.fullName}</h3><small>{u.domainRole?roles[u.domainRole]:ilmsRoleName(u.role)} · {u.lga||u.jurisdiction?.join(", ")||"Not assigned"}</small></div><span className="ilms-tag">{u.active?"Active":"Suspended"}</span></header>{u.id!==session.id&&["market-partner","extension-worker","lpres-admin"].includes(u.role)&&<details><summary>Edit institution assignment</summary><form className="ilms-form" onSubmit={e=>void updateScope(e,u)}><label>Assigned jurisdiction<select name="area" required defaultValue={u.jurisdiction?.[0]||u.lga||""}><option value="">Select LGA</option>{plateauLgas.filter(x=>!session.jurisdiction?.length||session.jurisdiction.includes(x)).map(x=><option key={x}>{x}</option>)}</select></label>{u.role==="lpres-admin"&&<label>Responsibility<select name="role" defaultValue={u.domainRole}>{(["health","supervisor","value","coordinator","security",...(u.domainRole==="admin"?["admin" as const]:[])] as const).map(r=><option key={r} value={r}>{roles[r]}</option>)}</select></label>}<div><button className="ilms-primary" disabled={busy}>Save assignment</button></div></form></details>}{u.id!==session.id&&<button type="button" className="ilms-secondary" disabled={busy} onClick={()=>void toggle(u)}>{u.active?"Suspend access":"Restore access"}</button>}</article>)}</div></Panel></>}
 <Panel title="Audit history">{!data.audit.length&&<Empty>No audit entries in your scope.</Empty>}<div className="ilms-list">{data.audit.slice(0,40).map(e=><article className="ilms-entry" key={e.id}><header><strong>{e.event}</strong><small>{new Date(e.at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</small></header><small>{data.users.find(u=>u.id===e.actor)?.name??"Authorized account"}</small></article>)}</div></Panel></div>
}
