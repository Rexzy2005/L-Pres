"use client";
import { useState } from "react";
import { FarmerVerification } from "./farmer-verification";
import { Select } from "@/components/ilms/select";
import { live, type LiveActor } from "@/lib/ilms-live-client";
import {Action,Badge,Card,Field,Notice,Pager,day,grid,input,options,places,read,secondary,useData,words,type Page} from "./trade-common";

const staffRoles=["health","supervisor","value","coordinator","security"];
const publicRoles=["livestock-farmer","crop-farmer"];
const allowedGrants=["manage-accounts","read-audit","verify-farmers","publish-advisories","institutional-reports","manage-extension","review-health","review-incidents","moderate-market"];
type Account={id:string;fullName:string;phone:string;role:string;domainRole?:string|null;lga?:string|null;active:boolean;organization?:string|null;verifiedAt?:string|null};
type Grant={id:string;permission:string;district:string};
type Representative={id:string;user_id:string;active:boolean;full_name:string};
type Org={id:string;name:string;district:string;status:string;decision_reason?:string;representatives?:Representative[]};
type Audit={id:string;action:string;resourceType:string;createdAt:string;outcome:string};

const roleOf=(actor:LiveActor|Account)=>actor.domainRole||actor.role;
const can=(actor:LiveActor,permission:string)=>actor.permissions.includes(permission);
const districtChoices=(actor:LiveActor)=>options(actor.permissions.includes("global-scope")?places:actor.jurisdiction?.length?actor.jurisdiction:actor.lga?[actor.lga]:[]);
const rolesFor=(actor:LiveActor)=>options(can(actor,"manage-permissions")?["partner","extension",...staffRoles]:["partner","extension"]);

export function OrganizationsLive({actor}:{actor:LiveActor}){
 const [version,bump]=useState(0),[choose,setChoose]=useState<string|null>(null);
 const orgs=useData<Page<Org>>("/trade/organizations",version);
 const accounts=useData<Page<Account>>(choose&&can(actor,"manage-accounts")?"/staff/accounts?limit=100":null,version);
 const manager=can(actor,"manage-accounts")||can(actor,"manage-organizations");
 const refresh=()=>bump(v=>v+1);
 const areas=districtChoices(actor);
 const people=(accounts.data?.items??[]).filter(a=>a.role==="market-partner"&&a.active);
 return <div className="grid gap-4">
 {manager&&<Card title="Register a market organization" description="Create a pending organization. A scoped officer must approve it before representatives can use the market."><Action label="Register organization" run={d=>live("/trade/organizations",{method:"POST",data:{name:read(d,"name"),district:read(d,"district")}})} onDone={refresh}><div className={grid}><Field label="Organization name"><input className={input} name="name" required maxLength={150}/></Field><Select label="Jurisdiction" name="district" required defaultValue={actor.lga??""} options={areas}/></div></Action></Card>}
 <Card title={manager?"Organization approvals":"Your organization"} description="Organization approval and individual account status are managed separately.">
 <Notice {...orgs} empty={orgs.data?.items.length===0?"No organizations are available in your jurisdiction.":undefined}/>
 <div className="grid gap-3">{(orgs.data?.items??[]).map(o=><article key={o.id} className="grid gap-3 rounded-xl border border-[#dce7dc] p-4">
  <header className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">{o.name}</h3><p className="text-sm text-[#49624d]">{o.district}</p></div><Badge value={o.status}/></header>
  {o.decision_reason&&<p className="text-sm">{o.decision_reason}</p>}
  {manager&&<>
   <details><summary className="cursor-pointer text-sm font-semibold">Edit organization</summary><div className="pt-3"><Action label="Save organization" run={d=>live("/trade/organizations/"+o.id,{method:"PATCH",data:{name:read(d,"name"),district:read(d,"district")}})} onDone={refresh}><div className={grid}><Field label="Organization name"><input className={input} name="name" defaultValue={o.name} required maxLength={150}/></Field><Select label="Jurisdiction" name="district" required defaultValue={o.district} options={areas}/></div></Action></div></details>
   <details><summary className="cursor-pointer text-sm font-semibold">{o.status==="approved"?"Suspend organization":"Approve organization"}</summary><div className="pt-3"><Action label={o.status==="approved"?"Suspend organization":"Approve organization"} confirmMessage={o.status==="approved"?"Suspend market access for all representatives of this organization?":undefined} run={d=>live("/trade/organizations/"+o.id+"/status",{method:"POST",data:{status:o.status==="approved"?"suspended":"approved",reason:read(d,"reason")}})} onDone={refresh}><Field label="Decision reason"><textarea className={input} name="reason" maxLength={1200} rows={2} required/></Field></Action></div></details>
   <details onToggle={e=>{if(e.currentTarget.open)setChoose(o.id)}}><summary className="cursor-pointer text-sm font-semibold">Representatives ({o.representatives?.length??0})</summary>
    <div className="mt-3 grid gap-3">{o.representatives?.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f2f6f1] p-3"><div><strong className="text-sm">{r.full_name}</strong><p className="text-xs">{r.active?"Active membership":"Suspended membership"}</p></div>{(r.active||o.status==="approved")&&<Action quiet label={r.active?"Suspend membership":"Restore membership"} run={()=>live("/trade/organizations/"+o.id+"/representatives",{method:"POST",data:{user_id:r.user_id,active:!r.active}})} onDone={refresh}/>}</div>)}
    {o.status==="approved"&&choose===o.id&&<>
     <Notice {...accounts} empty={!accounts.loading&&people.length===0?"No active market partner accounts were returned. Invite a representative through Account access and have them accept first.":undefined}/>
     {people.length>0&&<Action label="Activate representative" run={d=>live("/trade/organizations/"+o.id+"/representatives",{method:"POST",data:{user_id:read(d,"user_id"),active:true}})} onDone={refresh}><Select label="Representative account" name="user_id" options={people.filter(p=>!o.representatives?.some(r=>r.user_id===p.id)).map(p=>({value:p.id,label:p.fullName+" · "+(p.lga??"No jurisdiction")}))} required/></Action>}
    </>}</div>
   </details>
  </>}
 </article>)}</div></Card></div>;
}

function Grants({actor,person,areas}:{actor:LiveActor;person:Account;areas:{value:string;label:string}[]}){
 const [version,bump]=useState(0);
 const response=useData<Page<Grant>>("/staff/accounts/"+person.id+"/grants",version);
 const permissions=allowedGrants.filter(p=>can(actor,p));
 return <div className="grid gap-3 pt-3"><Notice {...response} empty={response.data?.items.length===0?"No delegated permissions.":undefined}/>
 {(response.data?.items??[]).map(g=><div key={g.id} className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm">{words(g.permission)} · {g.district}</span><Action quiet label="Revoke" confirmMessage="Revoke this permission?" run={()=>live("/staff/accounts/"+person.id+"/grants/"+g.id,{method:"DELETE"})} onDone={()=>bump(v=>v+1)}/></div>)}
 {permissions.length>0&&person.active&&staffRoles.includes(roleOf(person))&&<Action label="Delegate permission" run={d=>live("/staff/accounts/"+person.id+"/grants",{method:"POST",data:{district:read(d,"district"),permission:read(d,"permission")}})} onDone={()=>bump(v=>v+1)}><div className={grid}><Select label="Permission" name="permission" required options={options(permissions)}/><Select label="Jurisdiction" name="district" required defaultValue={person.lga??""} options={areas}/></div></Action>}
 </div>;
}

export function AccessLive({actor}:{actor:LiveActor}){
 const [version,bump]=useState(0),[offset,setOffset]=useState(0),[auditOffset,setAuditOffset]=useState(0),[term,search]=useState(""),[grants,setGrants]=useState(""),[invite,setInvite]=useState<{id:string;code:string;expiresAt:string}|null>(null);
 const accounts=useData<Page<Account>>(can(actor,"manage-accounts")?"/staff/accounts?limit=30&offset="+offset:null,version);
 const audit=useData<Page<Audit>>(can(actor,"read-audit")?"/staff/audit?limit=30&offset="+auditOffset:null,version);
 const refresh=()=>bump(v=>v+1),areas=districtChoices(actor),manages=can(actor,"manage-permissions");
 const items=accounts.data?.items??[], results=items.filter(p=>(p.fullName+" "+(p.organization??"")+" "+p.role).toLowerCase().includes(term.toLowerCase().trim()));
 return <div className="grid gap-4">
 {can(actor,"verify-farmers")&&<FarmerVerification key={actor.id} onVerified={refresh}/>}
 {can(actor,"manage-accounts")&&<>
 <Card title="Invite an institutional account" description="The server issues a time-limited code. Give it privately to the intended recipient.">
  <Action label="Issue invitation" run={async d=>{setInvite(null);setInvite(await live<{id:string;code:string;expiresAt:string}>("/staff/invitations",{method:"POST",data:{phone:read(d,"phone"),organization:read(d,"organization"),role:read(d,"role"),district:read(d,"district")}}));}}>
   <div className={grid}><Field label="Phone number"><input className={input} name="phone" type="tel" required maxLength={32}/></Field><Field label="Organization"><input className={input} name="organization" required maxLength={160}/></Field><Select label="Role" name="role" options={rolesFor(actor)} required/><Select label="Jurisdiction" name="district" required defaultValue={actor.lga??""} options={areas}/></div>
  </Action>
  {invite&&<div className="mt-4 rounded-lg bg-[#edf4ea] p-3 text-sm" role="status"><p>Expires {day(invite.expiresAt)}. Share this code privately:</p><code className="my-2 block break-all">{invite.code}</code><Action label="Revoke invitation" quiet confirmMessage="Revoke this unredeemed invitation?" run={()=>live("/staff/invitations/"+invite.id+"/revoke",{method:"POST"})} onDone={()=>setInvite(null)}/></div>}
 </Card>
 <Card title="Scoped accounts" description="Review account access, assignments, and eligible permission grants.">
  <Field label="Filter this page"><input className={input} type="search" value={term} onChange={e=>search(e.currentTarget.value)}/></Field>
  <div className="mt-4"><Notice {...accounts} empty={accounts.data&&!results.length?"No accounts match this page.":undefined}/></div>
  <div className="grid gap-3">{results.map(p=>{const role=roleOf(p),editable=p.id!==actor.id&&role!=="admin";return <article key={p.id} className="grid gap-3 rounded-xl border border-[#dce7dc] p-4">
   <header className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">{p.fullName}</h3><p className="text-sm text-[#49624d]">{words(role)} · {p.lga??"No jurisdiction"}{p.organization?" · "+p.organization:""}</p></div><Badge value={p.active?"active":"non-active"}/></header>
   {editable&&(!staffRoles.includes(role)||manages)&&<Action label={p.active?"Suspend account":"Activate account"} quiet confirmMessage={p.active?"Suspend this account and revoke its sessions?":undefined} run={()=>live("/staff/accounts/"+p.id+"/status",{method:"PATCH",data:{active:!p.active}})} onDone={refresh}/>}
   {editable&&manages&&!publicRoles.includes(role)&&<details><summary className="cursor-pointer text-sm font-semibold">Edit assignment</summary><div className="pt-3"><Action label="Save assignment" run={d=>live("/staff/accounts/"+p.id+"/assignment",{method:"PATCH",data:{role:read(d,"role"),district:read(d,"district")}})} onDone={refresh}><div className={grid}><Select label="Role" name="role" options={options(staffRoles.includes(role)?staffRoles:[role==="market-partner"?"partner":"extension"])} defaultValue={role==="market-partner"?"partner":role==="extension-worker"?"extension":role} required/><Select label="Jurisdiction" name="district" defaultValue={p.lga??""} options={areas} required/></div></Action></div></details>}
   {editable&&manages&&staffRoles.includes(role)&&<details onToggle={e=>{if(e.currentTarget.open)setGrants(p.id);else if(grants===p.id)setGrants("")}}><summary className="cursor-pointer text-sm font-semibold">Delegated permissions</summary>{grants===p.id&&<Grants actor={actor} person={p} areas={areas}/>}</details>}
   {editable&&can(actor,"verify-farmers")&&p.active&&p.verifiedAt&&publicRoles.includes(role)&&<details><summary className="cursor-pointer text-sm font-semibold">Update farmer verification</summary><div className="pt-3"><Action label="Save verification" run={d=>live("/staff/accounts/"+p.id+"/verification",{method:"POST",data:{reference:read(d,"reference"),expectedVerifiedAt:p.verifiedAt}})} onDone={refresh}><Field label="Institutional verification reference"><input className={input} name="reference" required minLength={3} maxLength={160}/></Field></Action></div></details>}
  </article>})}</div><Pager offset={offset} length={items.length} change={setOffset}/>
 </Card>
 </>}
 {can(actor,"read-audit")&&<Card title="Audit history"><Notice {...audit} empty={audit.data?.items.length===0?"No events were returned in your audit scope.":undefined}/><ol className="grid gap-2">{(audit.data?.items??[]).map(e=><li key={e.id} className="rounded-lg bg-[#f2f6f1] p-3 text-sm"><strong>{words(e.action.replaceAll("."," "))}</strong><p className="text-xs text-[#49624d]">{day(e.createdAt)} · {words(e.resourceType)} · {e.outcome}</p></li>)}</ol><Pager offset={auditOffset} length={audit.data?.items.length??0} change={setAuditOffset}/></Card>}
 {!can(actor,"manage-accounts")&&!can(actor,"read-audit")&&!can(actor,"verify-farmers")&&<Card title="Institutional access"><Notice empty="Your account does not have an assigned account-management or audit permission."/></Card>}
 </div>;
}
