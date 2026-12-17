"use client";
import { useEffect,useState,type FormEvent } from "react";
import { ilmsAuth,ilmsRoleName,plateauLgas,type IlmsDomainRole,type IlmsSession,type InstitutionalRole } from "@/lib/ilms-auth";
import { type View,roles } from "@/lib/ilms/domain";
import { workspaceService } from "@/lib/ilms/workspace-service";
import { Select } from "@/components/ilms/select";
import type { StaffView } from "@/lib/ilms/staff";
import { PermissionGrant } from "./staff-panel";
import { Panel,Empty,type Run } from "./operations-panel";

export function AccessPanel({data,session,staff,run}:{data:View;session:IlmsSession;staff?:StaffView;run?:Run}){
 const [accounts,setAccounts]=useState<(IlmsSession&{active:boolean})[]>([]);
 const [code,setCode]=useState("");
 const [error,setError]=useState("");
 const [role,setRole]=useState<InstitutionalRole>("market-partner");
 const [busy,setBusy]=useState(false);
 const [term,setTerm]=useState("");
 const can=session.domainRole==="admin"&&session.permissions?.includes("manage-accounts");
 const canDelegate=session.domainRole==="admin"&&(staff?.permissions.includes("manage-accounts")||staff?.permissions.includes("manage-staff-permissions"));
 const areas=plateauLgas.filter(x=>!session.jurisdiction?.length||session.jurisdiction.includes(x)).map(x=>({value:x,label:x}));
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
 <div className="ilms-fields"><label>Phone number<input name="phone" type="tel" required/></label><label>Organization<input name="organization" required maxLength={100}/></label><Select label="Workspace" value={role} onValueChange={v=>setRole(v as InstitutionalRole)} options={[{value:"market-partner",label:"Market partner"},{value:"extension-worker",label:"Extension worker"},{value:"lpres-admin",label:"L-PRES staff"}]}/><Select label="Jurisdiction" name="jurisdiction" options={areas} required/>{role==="lpres-admin"&&<Select label="Staff assignment" name="domainRole" options={["health","supervisor","value","coordinator","security"].map(r=>({value:r,label:roles[r as IlmsDomainRole]}))} required/>}</div>
 <div><button className="ilms-primary" disabled={busy}>Issue invitation</button></div>
 </form>{code&&<p role="status"><strong>Invitation code:</strong> <code>{code}</code>. Share it privately with the authorized recipient.</p>}</Panel>
 <Panel title="Account access"><label className="ilms-search">Find an account<input type="search" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search name or organization"/></label>{accounts.length===0&&<Empty>No accounts in your scope.</Empty>}<div className="ilms-list">{accounts.filter(u=>(u.fullName+" "+(u.organization??"")).toLowerCase().includes(term.toLowerCase())).map(u=><article className="ilms-entry" key={u.id}><header><div><h3>{u.fullName}</h3><small>{u.domainRole?roles[u.domainRole]:ilmsRoleName(u.role)} · {u.lga||u.jurisdiction?.join(", ")||"Not assigned"}</small></div><span className="ilms-tag">{u.active?"Active":"Suspended"}</span></header>{u.id!==session.id&&["market-partner","extension-worker","lpres-admin"].includes(u.role)&&<details><summary>Edit institution assignment</summary><form className="ilms-form" onSubmit={e=>void updateScope(e,u)}><Select label="Assigned jurisdiction" name="area" required defaultValue={u.jurisdiction?.[0]||u.lga||""} options={areas}/>{u.role==="lpres-admin"&&<Select label="Responsibility" name="role" defaultValue={u.domainRole} options={["health","supervisor","value","coordinator","security",...(u.domainRole==="admin"?["admin"]:[])].map(r=>({value:r,label:roles[r as IlmsDomainRole]}))} required/>}<div><button className="ilms-primary" disabled={busy}>Save assignment</button></div></form></details>}{u.id!==session.id&&<button type="button" className="ilms-secondary" disabled={busy} onClick={()=>void toggle(u)}>{u.active?"Suspend access":"Restore access"}</button>}</article>)}</div></Panel></>}
 {canDelegate&&staff&&run&&<Panel title="Permission delegation" description="Grant or revoke scoped authority for another administrator. Your own permissions cannot be changed here.">{!data.users.some(u=>u.role==="admin"&&u.id!==session.id&&u.enabled)&&<Empty>No other active administrators are in scope.</Empty>}<div className="ilms-list">{data.users.filter(u=>u.role==="admin"&&u.id!==session.id&&u.enabled&&(!session.jurisdiction?.length||session.jurisdiction.includes(u.area))).map(u=><article className="ilms-entry" key={u.id}><header><h3>{u.name}</h3><span className="ilms-tag">{u.area}</span></header><PermissionGrant staff={staff} target={u.id} run={run}/></article>)}</div></Panel>}
 <Panel title="Audit history">{!data.audit.length&&<Empty>No audit entries in your scope.</Empty>}<div className="ilms-list">{data.audit.slice(0,40).map(e=><article className="ilms-entry" key={e.id}><header><strong>{e.event}</strong><small>{new Date(e.at).toLocaleString("en-NG",{timeZone:"Africa/Lagos"})}</small></header><small>{data.users.find(u=>u.id===e.actor)?.name??"Authorized account"}</small></article>)}</div></Panel></div>
}
