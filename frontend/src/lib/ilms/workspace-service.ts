import { getIlmsSession,ilmsNotificationPreferences,type IlmsSession } from "../ilms-auth";
import { seed,transition,type State,type Role,type Input,type Notification } from "./domain";
import { operationTransition,operationView } from "./operations";
import { applyTracking,initialTracking,isReportedMissing,isTrackingAction,scopeTracking,type TrackingState,type TrackingDevice } from "../../components/ilms/tracking/tracking-domain";

import { exchangeTransition,initializeTrade,isExchangeAction,reconcileTrade,tradeView } from "./exchange-domain";
import { communicate,conversationView,reminders,tagWorkspaceNotifications } from "./communications";
import { staffTransition,staffView,assertMarketAccess } from "./staff";
import { reportTransition,scopeReportEvidence } from "./reports";
import { custodyTransition,custodyView } from "./custody";
import { livestockTransition,scopedLivestockDetail } from "./livestock";

type ProductState = State & TrackingState;
const storageKey="lpres.ilms.workspace.v1";
const now=()=>new Date().toISOString();
const uid=()=>crypto.randomUUID();
const rolesBySession={ "livestock-farmer":"farmer", "crop-farmer":"crop", "market-partner":"partner", "extension-worker":"extension" } as const;
export function authorizedRole(s:IlmsSession):Role|null{
 if(s.role!=="lpres-admin")return rolesBySession[s.role];
 return s.domainRole??null;
}
function loadState():ProductState{
 const raw=window.localStorage.getItem(storageKey);
 if(!raw)return initializeTrade({...seed(),...initialTracking("2026-12-16T09:15:00.000Z")} as ProductState) as ProductState;
 const state=JSON.parse(raw) as ProductState;
 if(!Array.isArray(state.users)||!Array.isArray(state.animals))throw Error("Workspace records could not be opened.");
 return state;
}
function scopedSession(){
 const session=getIlmsSession();
 if(!session?.onboardingComplete)throw Error("Sign in to continue.");
 const role=authorizedRole(session);
 if(!role)throw Error("Your workspace access has not been assigned.");
 return {session,role};
}
function synchronize(s:ProductState,session:IlmsSession,role:Role){
 const current=s.users.find(x=>x.id===session.id);
 const area=session.lga||session.jurisdiction?.[0]||current?.area||"Unassigned";
 const profile={id:session.id,role,name:session.fullName,area,farm:session.farmName||session.organization||current?.farm||"",enabled:true};
 if(current)Object.assign(current,profile);else s.users.push(profile);
}
function jurisdiction(s:ProductState,session:IlmsSession,owner:string){
 const area=s.users.find(u=>u.id===owner)?.area;
 return session.id===owner||!!area&&(session.jurisdiction?.includes(area)||area===s.users.find(u=>u.id===session.id)?.area);
}
function allowedNotification(n:Notification,session:IlmsSession){
 const category=n.category;
 return !category||category==="account"||category==="safety"||ilmsNotificationPreferences(session)[category];
}
function snapshot(s:ProductState,session:IlmsSession,role:Role){
 const a=session.id;
 const data=tradeView(s,a);
 if(role==="value"||role==="supervisor"){
  data.listings=data.listings.filter(l=>jurisdiction(s,session,l.owner));
  data.exchanges=data.exchanges.filter(e=>data.listings.some(l=>l.id===e.listing));
 }
 let marketAvailable=true;
 if(role==="partner"){try{assertMarketAccess(s,session)}catch{marketAvailable=false;data.listings=[];data.exchanges=[];data.messages=[];}}
 const track=scopeTracking(s,a);
 const ops=operationView(s,a);
 const privileged=role==="admin";
 const contacts=new Set(ops.contacts.map(x=>x.id));
 const staff=["health","supervisor","value","coordinator"].includes(role);
 const authorizedOwner=(owner:string)=>owner===a||staff&&jurisdiction(s,session,owner)||role==="extension"&&s.assignments[owner]===a;
 const filtered = {
   user:data.user,users:data.users.filter(u=>u.id===a||contacts.has(u.id)||privileged||staff&&jurisdiction(s,session,u.id)||role==="extension"&&s.assignments[u.id]===a),
   animals:data.animals.filter(x=>authorizedOwner(x.owner)),records:data.records.filter(x=>x.owner===a||["supervisor","extension"].includes(role)&&authorizedOwner(x.owner)),
   cases:ops.health,notices:ops.notices,listings:data.listings,exchanges:data.exchanges,
   devices:track.devices,incidents:track.incidents,trackingAnimals:track.trackingAnimals,trackingPreferences:track.trackingPreferences,trackingBoundaries:track.trackingBoundaries,
   support:ops.requests,messages:data.messages,notifications:data.notifications.filter(n=>allowedNotification(n,session)),
   audit:data.audit.filter(x=>privileged||jurisdiction(s,session,x.actor)),feed:data.feed,assignments:ops.assignments,
 };
 return {data:{...filtered,livestockDetail:scopedLivestockDetail(s,filtered),reportEvidence:scopeReportEvidence(s,filtered)},ops,custody:custodyView(s,a),conversations:marketAvailable?conversationView(s,a):[],staff:staffView(s,session),marketAvailable};
}
export type WorkspaceSnapshot=ReturnType<typeof snapshot>;

export interface WorkspaceGateway {
 get():Promise<WorkspaceSnapshot>;
 perform(action:string,input:Input):Promise<WorkspaceSnapshot>;
 auditAccess(event:string):Promise<void>;
}

export const workspaceService:WorkspaceGateway={
 async get():Promise<WorkspaceSnapshot>{
  const {session,role}=scopedSession();
  const s=loadState();synchronize(s,session,role);reminders(s,session.id);
  window.localStorage.setItem(storageKey,JSON.stringify(s));
  return snapshot(s,session,role);
 },
 async perform(action:string,input:Input):Promise<WorkspaceSnapshot>{
  const {session,role}=scopedSession();
  const s=loadState();synchronize(s,session,role);const actor=session.id;
  const previousIds=new Set(s.notifications.map(n=>n.id));
  if(role==="partner"&&!["read","notifications.read-all"].includes(action)&&!action.startsWith("staff."))assertMarketAccess(s,session);
  if(["ping","access","profile","report","case","notice","publish","support","visit","announce"].includes(action))throw Error("This action is unavailable in the workspace.");
  if((role==="value"||role==="supervisor")&&action==="trade.status"){const l=s.listings.find(x=>x.id===input.id);if(!l||!jurisdiction(s,session,l.owner))throw Error("Listing outside your jurisdiction.");}
  if(action==="assign"&&(!jurisdiction(s,session,input.worker)||!jurisdiction(s,session,input.farmer)))throw Error("Choose users in your jurisdiction.");
  if(action==="message"&&!operationView(s,actor).contacts.some(x=>x.id===input.to))throw Error("This contact is outside your assignment.");
  let next:ProductState;
  if(action==="notifications.read-all"){
   s.notifications.filter(n=>n.to===actor&&allowedNotification(n,session)).forEach(n=>{n.read=true;});next=s;
  } else if(isTrackingAction(action)){
   applyTracking(s,{actor,action,input,now,id:uid,notify:(to,text)=>s.notifications.unshift({id:uid(),to,text,read:false,at:now()})});
   s.audit.unshift({id:uid(),actor,event:action,at:now()});next=s;
  } else {
   if(action==="listing"&&input.resource==="Livestock"&&isReportedMissing(s,input.animal))throw Error("Resolve the missing livestock report before publishing availability.");
   next=(staffTransition(s,session,action,input)??communicate(s,actor,action,input)??(isExchangeAction(action)?exchangeTransition(s,actor,action,input):reportTransition(s,actor,action,input,(owner)=>jurisdiction(s,session,owner))??operationTransition(s,actor,action,input)??custodyTransition(s,actor,action,input)??livestockTransition(s,actor,action,input)??transition(s,actor,action,input))) as ProductState;
  }
  for(const d of next.devices as TrackingDevice[]){
   const animal=next.animals.find(a=>a.id===d.animal&&a.owner===d.owner&&a.state==="active");
   if(!animal&&!d.detachedAt)d.detachedAt=now();
  }
  reconcileTrade(next);reminders(next,actor);tagWorkspaceNotifications(previousIds,next,action,input);
  window.localStorage.setItem(storageKey,JSON.stringify(next));
  return snapshot(next,session,role);
 },
 async auditAccess(event:string):Promise<void>{
  const {session,role}=scopedSession();if(role!=="admin"||!session.permissions?.includes("manage-accounts"))throw Error("Account management access required.");
  const s=loadState();synchronize(s,session,role);s.audit.unshift({id:uid(),actor:session.id,event,at:now()});window.localStorage.setItem(storageKey,JSON.stringify(s));
 },
};
