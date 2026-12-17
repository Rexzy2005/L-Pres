import type { IlmsSession } from "../ilms-auth";
import type { Input, State } from "./domain";

type Organization = {id:string; name:string; area:string; status:"Pending"|"Approved"|"Suspended"; reason:string; updatedAt:string};
type Membership = {organization:string; person:string; active:boolean; updatedAt:string};
type Complaint = {id:string; reportBy:string; listedBy:string; area:string; subject:string; listing:string; resource?:State["listings"][number]["resource"]; exchange?:string; category:string; detail:string; openedAt:string; state:"Submitted"|"In review"|"Resolved"|"Dismissed"; ownerCanRespond:boolean; replies:{by:string; at:string; text:string}[]};
type StaffStore = {organizations:Organization[]; memberships:Membership[]; grants:Record<string,string[]>; complaints:Complaint[]};
type Extended = State & {staffAdministration?:StaffStore};
export const permissions = ["manage-accounts","manage-organizations","manage-staff-permissions"] as const;
export const complaintCategories = ["Misleading listing","Unavailable livestock or resource","Exchange disagreement","Unsafe or inappropriate conduct","Other"] as const;
const stamp=()=>new Date().toISOString();
const uid=()=>globalThis.crypto.randomUUID();
const areaFor=(s:State,who:string)=>s.users.find(x=>x.id===who)?.area;
function check(value:unknown,message:string):asserts value {if(!value)throw Error(message)}
function field(value:string|undefined,label:string,max=500){const v=value?.trim();check(v&&v.length<=max,"Enter a valid "+label+".");return v}
function data(s:State):StaffStore{
 return (s as Extended).staffAdministration??{
  organizations:[{id:"fixture-cooperative",name:"Plateau Produce Cooperative",area:areaFor(s,"partner")??"Bassa",status:"Approved",reason:"Initial institution record",updatedAt:"2026-12-16T09:15:00Z"}],
  memberships:[{organization:"fixture-cooperative",person:"partner",active:true,updatedAt:"2026-12-16T09:15:00Z"}],
  grants:{},complaints:[]
 };
}
function scope(s:State,session:IlmsSession,area:string){
 if(session.jurisdiction?.length)return session.jurisdiction.includes(area);
 if(session.role==="lpres-admin"&&session.domainRole==="admin")return true;
 return areaFor(s,session.id)===area&&area!=="Unassigned";
}
const isStaff=(s:IlmsSession)=>s.role==="lpres-admin";
const registryAllowed=(s:IlmsSession)=>isStaff(s)&&["supervisor","coordinator","health"].includes(s.domainRole??"");
const complaintsAllowed=(s:IlmsSession)=>isStaff(s)&&["supervisor","value"].includes(s.domainRole??"");
export function staffPermissions(s:State,session:IlmsSession):string[]{
 if(!isStaff(session)||session.domainRole!=="admin")return [];
 return Array.from(new Set([...(session.permissions??[]),...(data(s).grants[session.id]??[])]));
}
const has=(s:State,session:IlmsSession,permission:string)=>staffPermissions(s,session).includes(permission);
const organizationsAllowed=(s:State,session:IlmsSession)=>has(s,session,"manage-organizations")||has(s,session,"manage-accounts");
const canDelegate=(s:State,session:IlmsSession)=>!session.jurisdiction?.length&&(has(s,session,"manage-staff-permissions")||has(s,session,"manage-accounts"));
export function assertMarketAccess(s:State,session:IlmsSession){
 if(session.role!=="market-partner")return;
 const store=data(s);
 const member=store.memberships.find(m=>m.person===session.id&&m.active);
 check(member&&store.organizations.some(o=>o.id===member.organization&&o.status==="Approved"),"Market access is awaiting organization approval or has been suspended.");
}
function visibleListing(s:State,session:IlmsSession,l:State["listings"][number]){
 if(l.owner===session.id)return false;
 if(s.exchanges.some(e=>e.listing===l.id&&(e.to===session.id||e.from===session.id)))return true;
 return l.available&&(l.resource==="Livestock"?session.role==="market-partner":l.resource==="Manure"?session.role==="crop-farmer":session.role==="livestock-farmer");
}
export function staffView(s:State,session:IlmsSession){
 const store=data(s), staff=complaintsAllowed(session);
 const organizations=organizationsAllowed(s,session)?store.organizations.filter(o=>scope(s,session,o.area)):[];
 const registry=registryAllowed(session)?s.animals.filter(a=>{const area=areaFor(s,a.owner);return !!area&&scope(s,session,area)}).map(a=>{
   const u=s.users.find(x=>x.id===a.owner);
   return {id:a.id,name:a.name,species:a.species,tag:a.tag,quantity:a.state!=="active"?0:a.tag?1:a.untagged,state:a.state,farm:u?.farm||"Registered farm",area:u?.area??"Unassigned",group:!!a.group};
 }):[];
 return {
  registry,
  organizations,
  memberships:store.memberships.filter(m=>organizations.some(o=>o.id===m.organization)).map(m=>({...m,name:s.users.find(u=>u.id===m.person)?.name??m.person})),
  complaints:store.complaints.filter(c=>c.reportBy===session.id||c.listedBy===session.id&&c.ownerCanRespond||staff&&scope(s,session,c.area)).map(c=>({...c,self:c.reportBy===session.id,respondent:c.listedBy===session.id})),
  delegates:has(s,session,"manage-staff-permissions")||has(s,session,"manage-accounts")?Object.fromEntries(Object.entries(store.grants).filter(([id])=>{const area=areaFor(s,id);return !!area&&scope(s,session,area)})):{},
  mayReview:staff,
  mayDelegate:canDelegate(s,session),
  mayManageOrganizations:organizationsAllowed(s,session),
  permissions:staffPermissions(s,session),
 };
}
export type StaffView=ReturnType<typeof staffView>;

export function staffTransition(previous:State,session:IlmsSession,action:string,input:Input):State|undefined{
 if(!action.startsWith("staff."))return;
 const s=structuredClone(previous) as Extended;
 const actor=session.id;
 check(s.users.some(x=>x.id===actor&&x.enabled),"Your account is not active.");
 const store=s.staffAdministration??=data(s);
 const notify=(to:string,text:string,link?:string)=>s.notifications.unshift({id:uid(),to,text,at:stamp(),read:false,link});
 let audit=action;
 if(action==="staff.organization.create"){
  check(organizationsAllowed(s,session),"Organization administration is not available to this account.");
  const name=field(input.name,"organization name",100),area=field(input.area,"jurisdiction",60);
  check(scope(s,session,area),"Choose an authorized jurisdiction.");
  check(!store.organizations.some(o=>o.name.toLowerCase()===name.toLowerCase()&&o.area===area),"This organization already exists in this area.");
  store.organizations.push({id:uid(),name,area,status:"Pending",reason:"Awaiting review",updatedAt:stamp()});
  audit="Created organization for approval";
 }else if(action==="staff.organization.edit"){
  check(organizationsAllowed(s,session),"Organization administration is not available to this account.");
  const org=store.organizations.find(o=>o.id===input.id&&scope(s,session,o.area));
  check(org,"Organization unavailable.");
  const name=field(input.name,"organization name",100),area=field(input.area,"jurisdiction",60);
  check(scope(s,session,area),"Choose an authorized jurisdiction.");
  check(!store.organizations.some(o=>o.id!==org.id&&o.name.toLowerCase()===name.toLowerCase()&&o.area===area),"This organization already exists in this area.");
  check(area===org.area||!store.memberships.some(m=>m.organization===org.id&&m.active),"Suspend active memberships before moving this organization to another jurisdiction.");
  org.name=name;org.area=area;org.updatedAt=stamp();
  audit="Updated organization profile";
 }else if(action==="staff.organization.status"){
  check(organizationsAllowed(s,session),"Organization administration is not available to this account.");
  const org=store.organizations.find(o=>o.id===input.id&&scope(s,session,o.area));
  check(org,"Organization unavailable.");
  check(input.status==="Approved"||input.status==="Suspended","Choose a valid status.");
  check(org.status!==input.status,"Organization already has that status.");
  org.status=input.status;org.reason=field(input.reason,"decision reason");org.updatedAt=stamp();
  audit="Organization status: "+org.status;
 }else if(action==="staff.membership"){
  check(organizationsAllowed(s,session),"Organization administration is not available to this account.");
  const org=store.organizations.find(o=>o.id===input.id&&scope(s,session,o.area));
  const target=s.users.find(u=>u.id===input.person&&u.role==="partner");
  check(org&&target&&scope(s,session,target.area),"Choose a representative and organization in your jurisdiction.");
  check(input.active==="true"||input.active==="false","Choose an access status.");
  const active=input.active==="true";
  const old=store.memberships.find(m=>m.organization===org.id&&m.person===target.id);
  check(active||old,"Representative does not belong to this organization.");
  if(active){
   check(org.status==="Approved","Approve the organization before activating representatives.");
   check(!store.memberships.some(m=>m.person===target.id&&m.organization!==org.id&&m.active),"Suspend the existing organization membership first.");
  }
  if(old){old.active=active;old.updatedAt=stamp();}else store.memberships.push({organization:org.id,person:target.id,active,updatedAt:stamp()});
  audit=(active?"Activated":"Suspended")+" organization representative";
 }else if(action==="staff.permissions"){
  const held=staffPermissions(s,session);
  check(canDelegate(s,session),"Only a statewide account administrator can delegate permissions.");
  const target=s.users.find(u=>u.id===input.id&&u.role==="admin"&&u.enabled&&u.id!==actor);
  check(target&&scope(s,session,target.area),"Choose another administrator in your jurisdiction.");
  const permission=permissions.find(x=>x===input.permission);
  check(permission&&held.includes(permission),"Grant only permissions you hold.");
  check(input.active==="true"||input.active==="false","Choose Grant or Revoke.");
  const set=new Set(store.grants[target.id]??[]);
  if(input.active==="true")set.add(permission);else set.delete(permission);
  store.grants[target.id]=Array.from(set);
  audit=(input.active==="true"?"Delegated ":"Revoked ")+permission;
 }else if(action==="staff.complaint.create"){
  check(["livestock-farmer","crop-farmer","market-partner"].includes(session.role),"Only participants can report a listing or transaction.");
  assertMarketAccess(s,session);
  const l=s.listings.find(x=>x.id===input.listing);
  const e=input.exchange?s.exchanges.find(x=>x.id===input.exchange&&x.listing===l?.id&&(x.from===actor||x.to===actor)):undefined;
  check(l&&(!input.exchange||e)&& (e||visibleListing(s,session,l)),"Only a participant can report this listing or transaction.");
  check(!store.complaints.some(c=>c.reportBy===actor&&c.listing===l.id&&c.exchange===e?.id&&["Submitted","In review"].includes(c.state)),"You already have an open report for this activity.");
  const category=complaintCategories.find(x=>x===input.category);
  check(category,"Choose a report reason.");
  const area=areaFor(s,l.owner)??"Unassigned";
  const listedBy=e?(e.from===actor?e.to:e.from):l.owner;
  store.complaints.unshift({id:uid(),reportBy:actor,listedBy,area,subject:l.title,listing:l.id,resource:l.resource,exchange:e?.id,category,detail:field(input.detail,"report details"),openedAt:stamp(),state:"Submitted",ownerCanRespond:false,replies:[]});
  s.users.filter(u=>u.enabled&&["value","supervisor"].includes(u.role)&&u.area===area).forEach(u=>notify(u.id,"A listing or exchange report is awaiting review.","/workspace/complaints"));
  audit="Submitted listing or exchange report";
 }else if(action==="staff.complaint.review"||action==="staff.complaint.reply"){
  const c=store.complaints.find(z=>z.id===input.id);
  check(c&&["Submitted","In review"].includes(c.state),"This report is not open.");
  const reviewer=complaintsAllowed(session)&&scope(s,session,c.area);
  const note=field(input.note,action.endsWith("review")?"review note":"reply");
  if(action.endsWith("review")){
   check(reviewer,"This report is outside your assigned jurisdiction.");
   check(["review","request-reply","resolved","dismissed"].includes(input.event),"Choose a review action.");
   c.state=input.event==="resolved"?"Resolved":input.event==="dismissed"?"Dismissed":"In review";
   if(input.event==="request-reply"){c.ownerCanRespond=true;notify(c.listedBy,"An officer requested your response on an exchange report.","/workspace/complaints")}
   notify(c.reportBy,"Your exchange report is "+c.state.toLowerCase()+".","/workspace/complaints");
  }else{
   check(actor===c.reportBy||actor===c.listedBy&&c.ownerCanRespond,"You are not a party to this report.");
   s.users.filter(u=>u.enabled&&["value","supervisor"].includes(u.role)&&u.area===c.area).forEach(u=>notify(u.id,"A participant responded to an open exchange report.","/workspace/complaints"));
  }
  c.replies.push({by:actor,at:stamp(),text:note});
  audit="Updated exchange report";
 }else throw Error("Unknown staff operation.");
 s.audit.unshift({id:uid(),actor,event:audit,at:stamp()});
 return s;
}
