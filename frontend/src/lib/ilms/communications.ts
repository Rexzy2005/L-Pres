import type { Input, State, MessageAttachment, NotificationCategory } from "./domain";

type Context = { id:string; title:string; href:string; people:string[] };
const now=()=>new Date().toISOString();
const id=()=>crypto.randomUUID();
function validContact(state:State,other:string){return state.users.some(u=>u.id===other&&u.enabled);}
function pair(a:string,b:string){return [a,b].sort().join(":")}
function contexts(state:State,actor:string):Context[]{
 const u=state.users.find(x=>x.id===actor&&x.enabled); if(!u)return [];
 const list:Context[]=[];
 const add=(id:string,title:string,href:string,people:string[])=>{
  if(people.includes(actor)&&people.length===2&&people[0]!==people[1])list.push({id,title,href,people});
 };
 for(const x of state.exchanges){
  if(x.from!==actor&&x.to!==actor)continue;
  const l=state.listings.find(y=>y.id===x.listing);
  add("exchange:"+x.id,l?.title??"Exchange request",(l?.resource==="Livestock"?"/workspace/market":"/workspace/exchange")+"?request="+encodeURIComponent(x.id),[x.from,x.to]);
 }
 for(const x of state.support){
  if(x.assigned)add("support:"+x.id,"Extension request "+x.id.slice(0,8).toUpperCase(),"/workspace/support#request-"+x.id,[x.owner,x.assigned]);
 }
 for(const [farmer,worker] of Object.entries(state.assignments)){
  if(farmer===actor||worker===actor)add("assignment:"+farmer,"Extension support","/workspace/support",[farmer,worker]);
 }
 for(const x of state.cases){
  if(x.owner!==actor&&u.role!=="health")continue;
  const owner=state.users.find(y=>y.id===x.owner);
  for(const h of state.users.filter(y=>y.role==="health"&&y.area===owner?.area)){
   add("health:"+x.id+":"+h.id,"Health report "+x.id.slice(0,8).toUpperCase(),"/workspace/health#case-"+x.id,[x.owner,h.id]);
  }
 }
 return list;
}
export function conversationView(state:State,actor:string){
 const messages=state.messages.filter(m=>m.from===actor||m.to===actor);
 const cs=contexts(state,actor);
 const history=new Map(cs.map(c=>[c.id,c]));
 for(const m of messages){
  const key=m.context??"general:"+pair(m.from,m.to);
  if(!history.has(key))history.set(key,{id:key,title:m.contextTitle??"Past conversation",href:m.contextHref??"",people:[m.from,m.to]});
 }
 return Array.from(history.values()).map(c=>{
  const other=c.people.find(x=>x!==actor)??"";
  const ms=messages.filter(m=>(m.context??"general:"+pair(m.from,m.to))===c.id);
  return {id:c.id,title:c.title,href:c.href,other,
   person:state.users.find(x=>x.id===other)?.name??"Account unavailable",
   unread:ms.filter(m=>m.to===actor&&!m.readAt).length,
   open:validContact(state,other)&&cs.some(x=>x.id===c.id&&x.people.includes(other)),
   messages:ms.sort((a,b)=>a.at.localeCompare(b.at))};
 }).sort((a,b)=>b.unread-a.unread||
  (b.messages[b.messages.length-1]?.at??"").localeCompare(a.messages[a.messages.length-1]?.at??""));
}
export function communicate(previous:State,actor:string,action:string,input:Input):State|undefined{
 if(!["conversation.send","conversation.read","trade.message"].includes(action))return;
 const s=structuredClone(previous);
 if(!s.users.some(u=>u.id===actor&&u.enabled))throw Error("Sign in to continue.");
 const context=action==="trade.message"?"exchange:"+input.id:input.context;
 if(action==="conversation.read"){
  const thread=conversationView(s,actor).find(x=>x.id===context);
  if(!thread)throw Error("Conversation unavailable.");
  const mids=new Set(thread.messages.map(m=>m.id));
  s.messages.filter(m=>m.to===actor&&mids.has(m.id)).forEach(m=>{m.readAt??=now();});
  return s;
 }
 const conversation=contexts(s,actor).find(x=>x.id===context);
 const to=conversation?.people.find(x=>x!==actor);
 if(!conversation||!to||!validContact(s,to))throw Error("This conversation is not available to your account.");
 const text=input.detail?.trim()??"";
 const attachment=input.attachmentData?parseAttachment(input):undefined;
 if((!text&&!attachment)||text.length>500)throw Error("Write a message of up to 500 characters or add one attachment.");
 if(attachment&&s.messages.reduce((total,m)=>total+(m.attachment?.size??0),0)+attachment.size>1_200_000)throw Error("This browser has reached its attachment storage limit.");
 s.messages.push({id:id(),from:actor,to,text,at:now(),context,contextTitle:conversation.title,contextHref:conversation.href,attachment});
 s.notifications.unshift({id:id(),to,text:"New message: "+conversation.title,at:now(),read:false,link:"/workspace/messages?conversation="+encodeURIComponent(context),category:"messages"});
 return s;
}

export function reminders(state:State,actor:string){
 const u=state.users.find(x=>x.id===actor&&x.enabled&&x.role==="farmer");
 if(!u)return;
 const nigeria=new Intl.DateTimeFormat("en-NG",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Africa/Lagos"});
 const day=(t:number)=>{const parts=nigeria.formatToParts(new Date(t));return ["year","month","day"].map(x=>parts.find(p=>p.type===x)?.value).join("-")};
 const today=day(Date.now()),after=day(Date.now()+7*86400_000);
 for(const r of state.records){
  if(r.kind!=="Vaccination"||!r.due||r.due<today||r.due>after||r.owner!==actor)continue;
  const n="vaccination:"+r.id+":"+r.due;
  if(state.notifications.some(x=>x.id===n))continue;
  const animal=state.animals.find(x=>x.id===r.animal&&x.owner===actor&&x.state==="active");
  if(animal)state.notifications.unshift({id:n,to:actor,text:"Vaccination follow-up: "+animal.name+" · "+r.due,at:now(),read:false,link:"/workspace/health#vaccinations",category:"farmReminders"});
 }
}
export type ConversationView=ReturnType<typeof conversationView>;


export const MESSAGE_ATTACHMENT_MAX=300_000;
export const MESSAGE_ATTACHMENT_TYPES=["image/jpeg","image/png","image/webp","application/pdf"] as const;
function parseAttachment(input:Input):MessageAttachment{
 const mime=input.attachmentType, data=input.attachmentData, name=input.attachmentName?.trim();
 const prefix="data:"+mime+";base64,";
 if(!name||name.length>125||/[\x00-\x1f\x7f/\\]/.test(name)||!MESSAGE_ATTACHMENT_TYPES.some(x=>x===mime)||!data.startsWith(prefix))throw Error("Choose a JPEG, PNG, WebP or PDF file.");
 const b64=data.slice(prefix.length);
 if(!b64||b64.length>Math.ceil(MESSAGE_ATTACHMENT_MAX/3)*4||!/^([a-zA-Z0-9+/]{4})*([a-zA-Z0-9+/]{2}==|[a-zA-Z0-9+/]{3}=)?$/.test(b64))throw Error("The attachment is invalid or too large. Maximum 300 KB.");
 const raw=atob(b64);
 const magic=mime==="image/jpeg"?raw.startsWith("\xFF\xD8\xFF"):mime==="image/png"?raw.startsWith("\x89PNG\r\n\x1a\n"):mime==="image/webp"?raw.startsWith("RIFF")&&raw.slice(8,12)==="WEBP":raw.startsWith("%PDF-");
 if(!magic||raw.length>MESSAGE_ATTACHMENT_MAX)throw Error("The attachment file contents do not match the selected format.");
 return {mime,name,size:raw.length,data};
}

export function tagWorkspaceNotifications(previousIds:Set<string>,next:State,action:string,input:Input){
 let category:NotificationCategory|undefined, link:string|undefined;
 const clean=(id:string|undefined)=>id?encodeURIComponent(id):"";
 if(action.startsWith("tracking.")||action.startsWith("incident-")||action.startsWith("boundary-")||["pair","missing","recover","tracking-preferences","detach-tracker","reassign-tracker"].includes(action)){
  category="safety";const incident=input.id&&next.incidents.find(i=>i.id===input.id)||next.incidents.find(i=>i.animal===input.animal);
  link="/workspace/tracking"+(incident?"#incident-"+clean(incident.id):"");
 }else if(action.startsWith("custody.")){category="account";link="/workspace/livestock#custody";}
 else if(action==="ops.report"||action==="ops.health"||action.toLowerCase().includes("referral")){
  category="healthAdvisories";const record=next.cases.find(c=>c.id===input.id)??(action==="ops.report"?next.cases[0]:undefined);
  link="/workspace/health"+(record?"#case-"+clean(record.id):"");
 }else if(action==="ops.notice"||action==="ops.draft"){category="healthAdvisories";link="/workspace/advisories"+(input.id?"#notice-"+clean(input.id):"");}
 else if(action==="ops.support"||action==="ops.request"||action==="assign"||action.includes("field")||action.includes("task")){
  category="extensionUpdates";const request=next.support.find(r=>r.id===input.id)??(action==="ops.support"?next.support[0]:undefined);
  link=request?"/workspace/support#request-"+clean(request.id):action.includes("field")||action.includes("task")?"/workspace/field-activity":"/workspace/support";
 }else if(action.startsWith("trade.")){
  category="exchangeUpdates";
  const request=action==="trade.request"?next.exchanges[0]:next.exchanges.find(e=>e.id===input.id);
  const listing=next.listings.find(l=>l.id===(request?.listing??input.id));
  link=(listing?.resource==="Livestock"?"/workspace/market":"/workspace/exchange")+(request?"?request="+clean(request.id):"");
 }else if(action.startsWith("staff.")||action.startsWith("complaint.")){category="account";link="/workspace/notifications";}
 for(const n of next.notifications){
  if(previousIds.has(n.id))continue;
  n.category??=category;
  n.link??=link;
 }
}
