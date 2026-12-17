import { type Input, type Role, type State, speciesList, transition } from "./domain";

export type CaseAttachment = {name:string; mime:string; data:string};
export type FieldTask = {id:string; farmer:string; worker:string; title:string; due:string; done?:string; outcome?:string};
export type AssistedIntake = {id:string; worker:string; name:string; farm:string; species:string; date:string; stage:"Awaiting farmer"|"Completed"; farmer?:string};
export type VeterinaryEntry = {id:string; area:string; name:string; practice:string; credential:string; contact:string; status:"Pending"|"Verified"|"Declined"; review?:string};
const attachmentsAllowed = ["image/jpeg","image/png","image/webp","application/pdf"];
function attachment(input:Input):CaseAttachment|undefined {
 if(!input.attachment)return;
 const mime=input.attachmentMime;
 const prefix="data:"+mime+";base64,";
 assert(attachmentsAllowed.includes(mime)&&input.attachment.startsWith(prefix)&&input.attachment.length<=270000,"Choose a JPEG, PNG, WebP or PDF under 200 KB.");
 const raw=input.attachment.slice(prefix.length);
 assert(/^[A-Za-z0-9+/]+={0,2}$/.test(raw)&&raw.length%4===0,"Invalid attachment encoding.");
 const signature=atob(raw.slice(0,16));
 const verified=mime==="image/jpeg"?signature.startsWith("\xFF\xD8\xFF"):mime==="image/png"?signature.startsWith("\x89PNG\r\n\x1a\n"):mime==="image/webp"?signature.startsWith("RIFF")&&signature.slice(8)==="WEBP":signature.startsWith("%PDF-");
 assert(verified,"The attachment content does not match its file type.");
 return {name:required(input.attachmentName,"attachment name",160),mime,data:input.attachment};
}
type History = { by: string; at: string; event: string; note?: string };
export type HealthDetail = { affected: number; deaths: number; onset: string; severity: string; worker?: string; reviewer?: string; attachment?:CaseAttachment; history: History[] };
export type RequestDetail = { category: string; stage: string; due?: string; history: History[] };
export type NoticeDetail = { kind: "advisory" | "announcement"; severity: string; action: string; approvals: History[]; recipients: string[]; acknowledgments: Record<string,string>; expiry?: string; state: "Draft"|"Approved"|"Published"|"Withdrawn" };
type OpsData = { health: Record<string,HealthDetail>; requests: Record<string,RequestDetail>; notices: Record<string,NoticeDetail>; verified: Record<string,string>; tasks?: FieldTask[]; intakes?: AssistedIntake[]; vets?: VeterinaryEntry[]; risk: { affected: number; mortality: number } };
type ExtendedState = State & { operations?: OpsData };
const blank = ():OpsData => ({health:{},requests:{},notices:{},verified:{},risk:{affected:3,mortality:1}});
const now=()=>new Date().toISOString();
const id=()=>globalThis.crypto.randomUUID();
function assert(value:unknown, message:string):asserts value {if(!value)throw Error(message)}
function required(v:string|undefined, field:string, max=1000){const value=v?.trim();assert(value&&value.length<=max,"Enter a valid "+field+".");return value}
function count(v:string|undefined, min=0){const n=Number(v);assert(!!v&&Number.isInteger(n)&&n>=min&&n<=100000,"Enter a valid whole number.");return n}
function calendar(v:string|undefined, field:string){const d=required(v,field);assert(/^\d{4}-\d{2}-\d{2}$/.test(d)&&!Number.isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d,"Enter a valid "+field+".");return d}
export const assistanceCategories = ["Record keeping","Livestock guidance","Farm management","Animal health","Market linkages","Other assistance"] as const;
export const requestStages = ["Submitted","Assigned","In progress","Awaiting farmer response","Referred","Resolved","Closed"] as const;
export const noticeSeverity = ["Information","Watch","Urgent"] as const;

export function operationTransition(previous:State, actor:string, action:string, input:Input):State|undefined {
 if(!action.startsWith("ops."))return;
 const s=structuredClone(previous) as ExtendedState;
 const ops=s.operations??=blank(), u=s.users.find(x=>x.id===actor&&x.enabled);
 assert(u,"Account unavailable.");
 const allow=(...r:Role[])=>assert(r.includes(u.role),"This account cannot perform that action.");
 const inArea=(owner:string)=>s.users.some(x=>x.id===owner&&x.area===u.area);
 const inScope=(owner:string)=>owner===actor||inArea(owner);
 const event=(name:string,note?:string):History=>({by:actor,at:now(),event:name,note});
 const notify=(to:string,text:string,link?:string)=>s.notifications.unshift({id:id(),to,text,at:now(),read:false,link});
 switch(action){
 case "ops.report": {
  allow("farmer");
  const animal=s.animals.find(a=>a.id===input.animal&&a.owner===actor&&a.state==="active");
  assert(animal,"Choose your animal or group.");
  const affected=count(input.affected,1), deaths=count(input.deaths||"0");
  const available=animal.tag?1:animal.untagged+s.animals.filter(a=>a.group===animal.id&&a.state==="active").length;
  assert(deaths<=affected&&affected<=available,"Check the affected and death counts against this animal or group.");
  const onset=calendar(input.onset,"onset date"); assert(onset<=now().slice(0,10),"Onset cannot be in the future.");
  assert(["Routine","Urgent"].includes(input.severity),"Choose the observed severity.");
  const caseId=id();
  s.cases.unshift({id:caseId,owner:actor,animal:animal.id,detail:required(input.detail,"symptoms",500),stage:"Submitted",verification:""});
  ops.health[caseId]={affected,deaths,onset,severity:input.severity,attachment:attachment(input),history:[event("Submitted")]};
  s.users.filter(x=>x.enabled&&x.role==="health"&&x.area===u.area).forEach(x=>notify(x.id,"An animal health report is awaiting review.","/workspace/health#case-"+caseId));
  break;
 }
 case "ops.health": {
  const c=s.cases.find(x=>x.id===input.id);
  assert(c&&inScope(c.owner),"Health report unavailable.");
  const h=ops.health[c.id]??=( {affected:1,deaths:0,onset:"",severity:"Routine",history:[]} );
  const op=input.event;
  if(op==="Farmer response"){assert(c.owner===actor&&c.stage!=="Closed","This report cannot receive a response.");assert(h.history.some(x=>x.event==="Information requested"),"There is no open information request.");}
  else if(op==="Refer to animal health"){
   allow("extension");
   assert(c.stage!=="Closed"&&(h.worker===actor||s.assignments[c.owner]===actor),"This case is not assigned to you.");
   const reviewer=s.users.find(x=>x.id===input.reviewer&&x.enabled&&x.role==="health"&&x.area===u.area);
   assert(reviewer,"Choose an animal health officer in your jurisdiction.");
   h.reviewer=reviewer.id;c.stage="Referred";notify(reviewer.id,"An extension worker referred an animal health case.","/workspace/health#case-"+c.id);
  }
  else if(op==="Field observation"){allow("extension");assert((h.worker===actor||s.assignments[c.owner]===actor)&&c.stage!=="Closed","This case is not assigned to you.");}
  else {
   allow("health");assert(c.stage!=="Closed","This report is closed.");
   if(op==="Start review"){assert(c.stage==="Submitted","This report is already being reviewed.");c.stage="In review";}
   else if(op==="Refer to extension"){assert(c.stage!=="Submitted","Start the review first.");const officer=s.users.find(x=>x.id===input.worker&&x.enabled&&x.role==="extension"&&x.area===u.area);assert(officer,"Choose a worker in your jurisdiction.");h.worker=officer.id;c.stage="Referred";notify(officer.id,"You have an animal health follow-up.","/workspace/health#case-"+c.id);}
   else if(op==="Close report"){assert(c.stage!=="Submitted","Start the review first.");c.stage="Closed";c.verification=required(input.note,"professional assessment");}
   else {assert(c.stage!=="Submitted","Start the review first.");assert(["Information requested","Professional assessment"].includes(op),"Unknown case action.");}
  }
  h.history.push(event(op,op==="Start review"?undefined:required(input.note,"case note")));
  if(c.owner!==actor)notify(c.owner,"Health report: "+op.toLowerCase()+".","/workspace/health#case-"+c.id);
  else s.users.filter(x=>x.enabled&&x.role==="health"&&x.area===u.area).forEach(x=>notify(x.id,"The farmer responded to a health report.","/workspace/health#case-"+c.id));
  break;
 }
 case "ops.risk": {
  allow("health");ops.risk={affected:count(input.affected,1),mortality:count(input.mortality,1)};break;
 }
 case "ops.draft": {
  const kind=input.kind;
  if(kind==="advisory")allow("health");else {assert(kind==="announcement","Unknown communication type.");allow("supervisor");}
  const area=required(input.area,"target location");
  assert(area===u.area||area==="All"&&u.role==="supervisor","Choose a target in your jurisdiction.");
  const species=input.species==="All"?"All":speciesList.find(x=>x===input.species);
  assert(species,"Choose a livestock species.");
  assert(noticeSeverity.some(x=>x===input.severity),"Choose severity.");
  const expiry=input.expiry?calendar(input.expiry,"expiry date"):undefined;
  if(expiry)assert(expiry>=now().slice(0,10),"Expiry cannot precede today.");
  const n=id();
  s.notices.unshift({id:n,area,species,title:required(input.title,"title",120),text:required(input.detail,"description"),source:required(input.source,"source",180),state:"Draft"});
  ops.notices[n]={kind,severity:input.severity,action:required(input.guidance,"recommended action"),expiry,state:"Draft",approvals:[event("Drafted")],recipients:[],acknowledgments:{}};
  break;
 }
 case "ops.notice": {
  const n=s.notices.find(x=>x.id===input.id), d=ops.notices[input.id];assert(n&&d,"Notice unavailable.");
  const op=input.event;
  if(op==="Acknowledge"){assert(n.state==="Published"&&d.state==="Published"&&d.recipients.includes(actor),"Notice not available to this account.");d.acknowledgments[actor]??=now();break;}
  allow("supervisor");assert(n.area===u.area||n.area==="All","Notice outside your jurisdiction.");
  if(op==="Approve"){assert(d.state==="Draft","Only drafts can be approved.");d.state="Approved";}
  else if(op==="Publish"){
   assert(d.state==="Approved","Approve the notice before publishing.");
   assert(!d.expiry||d.expiry>=now().slice(0,10),"This notice has expired.");
   d.state="Published";n.state="Published";
   d.recipients=s.users.filter(x=>x.enabled&&["farmer","crop"].includes(x.role)&&(n.area==="All"||x.area===n.area)&&(n.species==="All"||s.animals.some(a=>a.owner===x.id&&a.species===n.species))).map(x=>x.id);
   d.recipients.forEach(x=>notify(x,"New "+d.kind+": "+n.title));
  } else if(op==="Withdraw"){assert(d.state==="Published","Only published notices can be withdrawn.");d.state="Withdrawn";n.state="Draft";d.recipients.forEach(x=>notify(x,"Notice withdrawn: "+n.title));}
  else throw Error("Unknown publication action.");
  d.approvals.push(event(op,op==="Withdraw"?required(input.note,"reason for withdrawal"):undefined));
  break;
 }
 case "ops.support":{
  allow("farmer","crop");
  const category=assistanceCategories.find(x=>x===input.category);assert(category,"Choose a request category.");
  const assigned=s.assignments[actor]??"", request=id();
  s.support.unshift({id:request,owner:actor,detail:required(input.detail,"request description"),assigned,state:"Open",note:""});
  ops.requests[request]={category,stage:assigned?"Assigned":"Submitted",history:[event("Submitted")]};
  if(assigned)notify(assigned,"A farmer has requested assistance.","/workspace/support#request-"+request);
  else s.users.filter(x=>x.enabled&&x.role==="coordinator"&&x.area===u.area).forEach(x=>notify(x.id,"An assistance request is awaiting assignment.","/workspace/support#request-"+request));
  break;
 }
 case "ops.request":{
  const r=s.support.find(x=>x.id===input.id);assert(r,"Request unavailable.");
  const d=ops.requests[r.id]??={category:"Other assistance",stage:"Submitted",history:[]};
  const next=input.event;
  if(next==="Reply"){assert(r.owner===actor&&d.stage==="Awaiting farmer response","No response is requested.");d.stage="In progress";if(r.assigned)notify(r.assigned,"The farmer replied to an assistance request.","/workspace/support#request-"+r.id);}
  else {
   allow("extension","coordinator");
   assert(r.assigned===actor||u.role==="coordinator"&&inArea(r.owner),"Request outside your assignment.");
   assert(!["Closed","Resolved"].includes(d.stage)||d.stage==="Resolved"&&next==="Closed","This request is resolved.");
   if(next==="Schedule visit"){d.due=calendar(input.due,"visit date");assert(d.due>=now().slice(0,10),"Choose today or a future visit date.");r.state="Scheduled";d.stage="In progress";}
   else if(next==="Assign"){allow("coordinator");const w=s.users.find(x=>x.id===input.worker&&x.enabled&&x.role==="extension"&&x.area===u.area);assert(w,"Choose a worker in your jurisdiction.");r.assigned=w.id;d.stage="Assigned";notify(w.id,"An assistance request has been assigned to you.","/workspace/support#request-"+r.id);}
   else {assert(["In progress","Awaiting farmer response","Referred","Resolved","Closed"].includes(next),"Invalid request status.");d.stage=next;r.state=["Resolved","Closed"].includes(next)?"Closed":"Open";}
   notify(r.owner,"Assistance request: "+d.stage.toLowerCase()+".","/workspace/support#request-"+r.id);
  }
  const note=required(input.note,"request note");
  d.history.push(event(next,note));r.note=note;break;
 }
 case "ops.fieldTask":{
  allow("extension");
  const farmer=s.users.find(x=>x.id===input.farmer&&x.role==="farmer"&&x.enabled);
  assert(farmer&&s.assignments[farmer.id]===actor,"Choose a farmer assigned to you.");
  const due=calendar(input.due,"follow-up date");assert(due>=now().slice(0,10),"Choose today or a future date.");
  (ops.tasks??=[]).unshift({id:id(),farmer:farmer.id,worker:actor,title:required(input.title,"follow-up title",120),due});break;
 }
 case "ops.fieldComplete":{
  allow("extension");
  const task=ops.tasks?.find(x=>x.id===input.id&&x.worker===actor&&!x.done&&s.assignments[x.farmer]===actor);
  assert(task,"Follow-up task unavailable.");task.outcome=required(input.note,"follow-up outcome",500);task.done=now();break;
 }
 case "ops.intake":{
  allow("extension");
  (ops.intakes??=[]).unshift({id:id(),worker:actor,name:required(input.name,"farmer name",100),farm:required(input.farm,"farm name",100),species:required(input.species,"species",120),date:now(),stage:"Awaiting farmer"});break;
 }
 case "ops.intakeComplete":{
  allow("extension");
  const draft=ops.intakes?.find(x=>x.id===input.id&&x.worker===actor&&x.stage==="Awaiting farmer");
  const farmer=s.users.find(x=>x.id===input.farmer&&x.role==="farmer"&&x.enabled);
  assert(draft&&farmer&&s.assignments[farmer.id]===actor,"Choose an assigned farmer with a completed registration.");
  draft.stage="Completed";draft.farmer=farmer.id;notify(farmer.id,"Your extension officer completed the assisted onboarding record.");break;
 }
 case "ops.vetSubmit":{
  allow("health");const contact=required(input.contact,"contact number",28);assert(/^\+?[0-9 ()-]{7,28}$/.test(contact),"Enter a valid contact number.");
  const reference=required(input.credential,"credential reference",80);
  const entries=ops.vets??=[];
  assert(!entries.some(x=>x.credential.toLowerCase()===reference.toLowerCase()&&x.status!=="Declined"),"This credential is already on file.");
  entries.unshift({id:id(),area:u.area,name:required(input.name,"professional name",100),practice:required(input.practice,"practice name",120),credential:reference,contact,status:"Pending"});break;
 }
 case "ops.vetReview":{
  allow("supervisor");const vet=ops.vets?.find(x=>x.id===input.id&&x.area===u.area&&x.status==="Pending");
  assert(vet&&(input.status==="Verified"||input.status==="Declined"),"Credential review unavailable.");
  vet.status=input.status;vet.review=required(input.note,"review note",350);break;
 }
 case "ops.export": allow("supervisor"); break;
 case "ops.verify":{
  allow("supervisor");const f=s.users.find(x=>x.id===input.id&&x.role==="farmer");
  assert(f&&inArea(f.id),"Farmer outside your jurisdiction.");ops.verified[f.id]=required(input.note,"verification reference",160);break;
 }
 case "ops.assist":{
  allow("extension");const farmer=s.users.find(x=>x.id===input.farmer&&x.role==="farmer"&&x.enabled);
  assert(farmer&&s.assignments[farmer.id]===actor,"Farmer is not assigned to you.");
  assert(input.kind==="animal"||input.kind==="record","Choose a permitted assisted action.");
  const next=transition(s,farmer.id,input.kind,input.kind==="record"?{...input,kind:input.activityKind}:input);
  next.audit[0]={...next.audit[0],actor,event:"Assisted "+input.kind+" for "+farmer.id};return next;
 }
 default:throw Error("Unknown operation.");
 }
 s.audit.unshift({id:id(),actor,event:action,at:now()});return s;
}

export function operationView(state:State, actor:string){
 const ops=(state as ExtendedState).operations??blank(), user=state.users.find(x=>x.id===actor);
 assert(user,"Account unavailable.");
 const area=(id:string)=>state.users.find(x=>x.id===id)?.area===user.area;
 const ownCases=state.cases.filter(c=>c.owner===actor||["health","supervisor"].includes(user.role)&&area(c.owner)||user.role==="extension"&&(ops.health[c.id]?.worker===actor||state.assignments[c.owner]===actor));
 const ownRequests=state.support.filter(r=>r.owner===actor||r.assigned===actor||["supervisor","coordinator"].includes(user.role)&&area(r.owner));
 const notices=state.notices.filter(n=>{const d=ops.notices[n.id];return d&&(d.recipients.includes(actor)||["health","supervisor"].includes(user.role)&&(n.area===user.area||n.area==="All"));});
 const contacts=state.users.filter(x=>x.enabled&&x.id!==actor&&(Object.entries(state.assignments).some(([owner,staff])=>owner===actor&&staff===x.id||owner===x.id&&staff===actor)||state.exchanges.some(e=>e.from===actor&&e.to===x.id||e.to===actor&&e.from===x.id)||state.support.some(r=>r.owner===actor&&r.assigned===x.id||r.assigned===actor&&r.owner===x.id)||state.cases.some(c=>c.owner===actor&&x.role==="health"&&x.area===user.area||c.owner===x.id&&user.role==="health"&&area(c.owner))||state.messages.some(m=>m.from===actor&&m.to===x.id||m.to===actor&&m.from===x.id)));
 return {health:ownCases.map(c=>({...c,info:ops.health[c.id],priority:!!ops.health[c.id]&&(ops.health[c.id].affected>=ops.risk.affected||ops.health[c.id].deaths>=ops.risk.mortality||ops.health[c.id].severity==="Urgent")})),requests:ownRequests.map(r=>({...r,info:ops.requests[r.id]})),notices:notices.map(n=>{const details=ops.notices[n.id];const {recipients,acknowledgments,...info}=details;return {...n,info,acknowledged:!!acknowledgments[actor],audience:user.role==="supervisor"?recipients.length:undefined,acknowledgedCount:user.role==="supervisor"?Object.keys(acknowledgments).length:undefined};}),contacts:contacts.map(({id,name,role})=>({id,name,role})),assigned:state.users.find(x=>x.id===state.assignments[actor])?.name,verified:Object.fromEntries(Object.entries(ops.verified).filter(([id])=>id===actor||user.role==="supervisor"&&area(id))),assignments:Object.fromEntries(Object.entries(state.assignments).filter(([owner,staff])=>owner===actor||staff===actor||["coordinator","supervisor"].includes(user.role)&&area(owner))),risk:user.role==="health"?ops.risk:undefined,
 tasks:(ops.tasks??[]).filter(x=>x.worker===actor&&state.assignments[x.farmer]===actor||["supervisor","coordinator"].includes(user.role)&&area(x.farmer)),
 intakes:(ops.intakes??[]).filter(x=>x.worker===actor),
 healthOfficers:user.role==="extension"?state.users.filter(x=>x.enabled&&x.role==="health"&&x.area===user.area).map(({id,name})=>({id,name})):[],
 vets:(ops.vets??[]).filter(x=>x.area===user.area&&(["supervisor","health"].includes(user.role)||x.status==="Verified"&&["farmer","extension"].includes(user.role))).map(x=>["health","supervisor"].includes(user.role)?x:{...x,credential:"",review:undefined})};
}
export type OperationsView=ReturnType<typeof operationView>;
