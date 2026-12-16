export type Role = "farmer" | "crop" | "partner" | "extension" | "health" | "supervisor" | "value" | "coordinator" | "security" | "admin";
export type Species = "Cattle" | "Goats" | "Sheep" | "Poultry" | "Pigs" | "Rabbits" | "Other";
export type Kind = "Feeding" | "Feed purchase" | "Production" | "Vaccination" | "Medication" | "Breeding" | "Birth" | "Acquisition" | "Mortality" | "Sale" | "Income" | "Expense";
export const speciesList: Species[] = ["Cattle", "Goats", "Sheep", "Poultry", "Pigs", "Rabbits", "Other"];
export const kinds: Kind[] = ["Feeding","Feed purchase","Production","Vaccination","Medication","Breeding","Birth","Acquisition","Mortality","Sale","Income","Expense"];
export const roles: Record<Role,string> = {farmer:"Livestock farmer",crop:"Crop farmer",partner:"Market partner",extension:"Extension worker",health:"Animal health officer",supervisor:"Institutional supervisor",value:"Value chain officer",coordinator:"Extension coordinator",security:"Security focal officer",admin:"System administrator"};
type Profile = {id:string; role:Role; name:string; area:string; farm:string; enabled:boolean};
type Animal = {id:string; owner:string; name:string; species:Species; group?:string; untagged:number; state:"active"|"sold"|"deceased"|"transferred"; tag:string};
type Entry = {id:string; owner:string; at:string; animal:string; kind:Kind; quantity:number; amount:number; note:string; due?:string};
type Case = {id:string; owner:string; animal:string; detail:string; stage:"Submitted"|"In review"|"Referred"|"Closed"; verification:string};
type Notice = {id:string; area:string; species:Species|"All"; title:string; text:string; state:"Draft"|"Published"; source:string};
type Listing = {id:string; owner:string; title:string; resource:"Feed"|"Manure"|"Livestock"; animal:string; quantity:number; unit:string; available:boolean};
type Exchange = {id:string; listing:string; from:string; to:string; quantity:number; state:"Requested"|"Accepted"|"Declined"|"Completed"|"Cancelled"};
type Point = {at:string; x?:number; y?:number; latitude?:number; longitude?:number; receivedAt?:string; id?:string};
type Device = {id:string; owner:string; animal:string; serial:string; points:Point[]; capabilities?:{coordinates:boolean;battery:boolean;siteEvents:boolean}; connection?:"reporting"|"offline"|"unknown"; battery?:number; detachedAt?:string};
type Incident = {id:string; owner:string; animal:string; reason:string; state:"Open"|"Recovered"; at:string; kind?:"missing"|"suspected-theft"|"boundary"|"device"; quantity?:number; details?:string; resolvedAt?:string};
type Support = {id:string; owner:string; detail:string; assigned:string; state:"Open"|"Scheduled"|"Closed"; note:string};
type Message = {id:string; from:string; to:string; text:string; at:string; context?:string; contextTitle?:string; contextHref?:string; readAt?:string};
type Notification = {id:string; to:string; text:string; read:boolean; at:string; link?:string};
export type State = {users:Profile[]; animals:Animal[]; records:Entry[]; cases:Case[]; notices:Notice[]; listings:Listing[]; exchanges:Exchange[]; devices:Device[]; incidents:Incident[]; support:Support[]; messages:Message[]; notifications:Notification[]; audit:{id:string; actor:string; event:string; at:string}[]; feed:Record<string,number>; assignments:Record<string,string>};
export type Input=Record<string,string>;
const date=()=>new Date().toISOString();
const id=()=>globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const ensure=(ok:unknown, message:string):void=>{if(!ok)throw new Error(message)};
function req<T>(item:T|undefined,message:string):T {if(item===undefined)throw new Error(message);return item}
function label(input:Input,k:string){const s=(input[k]??"").trim();ensure(s.length>0 && s.length<=500,"Enter a value for "+k+".");return s}
function qty(input:Input,key:string,minimum=1,max=1000000){const n=Number(label(input,key));ensure(Number.isFinite(n)&&n>=minimum&&n<=max,"Enter a valid "+key+".");return n}
const count=(i:Input,k:string)=>{const n=qty(i,k);ensure(Number.isInteger(n),"Animal counts must be whole numbers.");return n};
const species=(value:string)=>req(speciesList.find(x=>x===value),"Choose a valid species.");
const users:Profile[]=([
["farmer","farmer","Dara Musa","Bassa","Rukuba Farm"],
["neighbour","farmer","Tani Davou","Jos South","Bukuru Farm"],
["crop","crop","Miri Yakubu","Bassa","Meadow Crop Farm"],
["partner","partner","Musa Yakubu","Bassa","Plateau Produce Cooperative"],
["extension","extension","Ladi Danjuma","Bassa","Extension Desk"],
["health","health","Animal Health Desk","Bassa","L-PRES Plateau"],
["supervisor","supervisor","Review Desk","Bassa","L-PRES Plateau"],
["value","value","Value Chain Desk","Bassa","L-PRES Plateau"],
["coordinator","coordinator","Extension Coordination Desk","Bassa","L-PRES Plateau"],
["security","security","Security Desk","Bassa","L-PRES Plateau"],
["admin","admin","Access Desk","Bassa","L-PRES Plateau"]
] as [string,Role,string,string,string][]).map(([id,role,name,area,farm])=>({id,role,name,area,farm,enabled:true}));
export function seed():State {
 const at="2026-12-16T09:15:00.000Z";
 return {users:users.map(x=>({...x})),animals:[{id:"cow",owner:"farmer",name:"Karu",species:"Cattle",tag:"IL-024",untagged:0,state:"active"},{id:"goats",owner:"farmer",name:"Rukuba goat herd",species:"Goats",tag:"",untagged:12,state:"active"},{id:"sheep",owner:"neighbour",name:"Bukuru sheep group",species:"Sheep",tag:"",untagged:7,state:"active"}],records:[{id:"entry",owner:"farmer",at,animal:"cow",kind:"Feed purchase",quantity:40,amount:12500,note:"Maize bran replenishment"}],cases:[],notices:[],listings:[{id:"feed",owner:"crop",title:"Maize stalk residue",resource:"Feed",animal:"",quantity:40,unit:"kg",available:true},{id:"manure",owner:"farmer",title:"Bagged farm manure",resource:"Manure",animal:"",quantity:12,unit:"bags",available:true}],exchanges:[],devices:[{id:"gps",animal:"cow",owner:"farmer",serial:"IL-GPS-024",points:[{at,x:28,y:68}]}],incidents:[],support:[],messages:[],notifications:[],audit:[],feed:{farmer:40},assignments:{farmer:"extension"}};
}
export function population(animals:Animal[]){return animals.reduce((n,a)=>n+(a.state==="active"?(a.tag ? 1 : a.untagged):0),0)}
const ops=["health","supervisor","value"] as Role[];
export function view(s:State,actor:string) {
 const u=req(s.users.find(x=>x.id===actor&&x.enabled),"This account is not active.");
 const assigned=(owner:string)=>s.assignments[owner]===actor;
 const farmVisible=(owner:string)=>owner===actor||ops.includes(u.role)||(u.role==="extension"&&assigned(owner));
 const healthVisible=(owner:string)=>owner===actor||u.role==="health"||u.role==="supervisor"||(u.role==="extension"&&assigned(owner));
 const gpsVisible=(owner:string)=>owner===actor||(u.role==="security"&&s.users.find(x=>x.id===owner)?.area===u.area);
 return {...s,user:u, users:s.users.filter(x=>x.enabled||u.role==="admin"),animals:s.animals.filter(x=>farmVisible(x.owner)),records:s.records.filter(x=>x.owner===actor||u.role==="supervisor"||(u.role==="extension"&&assigned(x.owner))),cases:s.cases.filter(x=>healthVisible(x.owner)),notices:s.notices.filter(x=>["health","supervisor"].includes(u.role)||(x.state==="Published"&&(x.area===u.area||x.area==="All")&&(x.species==="All"||s.animals.some(a=>a.owner===actor&&a.species===x.species)))),listings:s.listings.filter(x=>x.owner===actor||((x.available||["value","supervisor"].includes(u.role))&&(x.resource==="Livestock"?["partner","value","supervisor"].includes(u.role):["farmer","crop","value","supervisor"].includes(u.role)))),exchanges:s.exchanges.filter(x=>x.from===actor||x.to===actor||["supervisor","value"].includes(u.role)),devices:s.devices.filter(x=>gpsVisible(x.owner)),incidents:s.incidents.filter(x=>gpsVisible(x.owner)||(u.role==="extension"&&assigned(x.owner))),support:s.support.filter(x=>x.owner===actor||x.assigned===actor||["supervisor","coordinator"].includes(u.role)),messages:s.messages.filter(x=>x.from===actor||x.to===actor),notifications:s.notifications.filter(x=>x.to===actor),audit:u.role==="supervisor"||u.role==="admin"?s.audit:[],feed:{[actor]:s.feed[actor]??0}};
}
export type View=ReturnType<typeof view>;
export function transition(previous:State,actor:string,action:string,i:Input):State {
 const s=JSON.parse(JSON.stringify(previous)) as State;
 const u=req(s.users.find(x=>x.enabled&&x.id===actor),"Account unavailable.");
 const allow=(...r:Role[])=>ensure(r.includes(u.role),"This account cannot perform that action.");
 const animal=(a:string)=>req(s.animals.find(x=>x.id===a&&x.owner===actor&&x.state==="active"),"Choose one of your active animals or groups.");
 const notify=(to:string,text:string)=>s.notifications.unshift({id:id(),to,text,read:false,at:date()});
 const officer=()=>req(s.users.find(x=>x.role==="health"&&x.enabled),"No health officer assigned.").id;
 switch(action){
 case "profile": u.name=label(i,"name");u.farm=label(i,"farm");u.area=label(i,"area");break;
 case "animal":{
   allow("farmer");const tag=i.mode==="Group"?"":label(i,"tag");const group=i.group?animal(i.group):undefined;
   const sp=group?.species??species(i.species);
   ensure(!tag||!s.animals.some(a=>a.tag.toLowerCase()===tag.toLowerCase()),"This tag is already registered.");
   if(group){ensure(!group.tag&&!!tag&&group.untagged>0,"Choose a group with an untagged member.");group.untagged--;}
   s.animals.push({id:id(),owner:actor,name:label(i,"name"),species:sp,tag,group:group?.id,untagged:tag?0:count(i,"quantity"),state:"active"});break;
 }
 case "record":{
   allow("farmer");const kind=req(kinds.find(k=>k===i.kind),"Select a record type.");
   const a=i.animal?animal(i.animal):undefined;
   const populationEffect=["Birth","Acquisition","Mortality","Sale"].includes(kind);
   const n=populationEffect?count(i,"quantity"):i.quantity?qty(i,"quantity"):1;
   const amount=i.amount?qty(i,"amount",0):0;ensure(amount===0||["Feed purchase","Sale","Income","Expense"].includes(kind),"This record type does not affect finances.");
   if(["Vaccination","Medication","Breeding","Production","Feeding"].includes(kind))req(a,"Choose an animal or group for this record.");
   if(i.due)ensure(kind==="Vaccination"&&/^\d{4}-\d{2}-\d{2}$/.test(i.due),"A follow-up date is for vaccination records only.");
   if(populationEffect){
     const a1=req(a,"Select an animal or group.");
     if(kind==="Birth"||kind==="Acquisition"){
       ensure(!a1.tag,"Record births and acquisitions against a group, or register a new animal.");a1.untagged+=n;
     }else if(a1.tag){
       ensure(n===1,"A tagged animal counts once.");a1.state=kind==="Sale"?"sold":"deceased";
       s.listings.filter(l=>l.animal===a1.id).forEach(l=>{l.available=false});
     }else{ensure(n<=a1.untagged,"Select specific tagged animals separately. There are not enough untagged animals.");a1.untagged-=n;}
   }
   if(kind==="Feeding"){ensure(n<=(s.feed[actor]??0),"Not enough feed in stock.");s.feed[actor]=(s.feed[actor]??0)-n}
   if(kind==="Feed purchase")s.feed[actor]=(s.feed[actor]??0)+n;
   s.records.unshift({id:id(),owner:actor,animal:a?.id??"",kind,quantity:n,amount,note:(i.note??"").trim().slice(0,500),at:date(),due:i.due||undefined});break;
 }
 case "transfer":{
   allow("farmer");const source=animal(i.source), target=animal(i.target);
   ensure(source.id!==target.id&&!source.tag&&!target.tag&&source.species===target.species,"Choose two groups of the same species.");
   const n=count(i,"quantity");ensure(n<=source.untagged,"There are not enough untagged animals to transfer.");
   source.untagged-=n;target.untagged+=n;
   s.records.unshift({id:id(),owner:actor,at:date(),animal:target.id,kind:"Acquisition",quantity:n,amount:0,note:"Internal group transfer from "+source.name+". No farm population change."});break;
 }
 case "announce":{
   allow("supervisor");const title=label(i,"title"),detail=label(i,"detail"),area=label(i,"area");
   s.users.filter(x=>x.enabled&&x.id!==actor&&(area==="All"||x.area===area)).forEach(x=>notify(x.id,title+": "+detail));break;
 }
 case "report":{allow("farmer");const a=animal(i.animal);s.cases.unshift({id:id(),owner:actor,animal:a.id,detail:label(i,"detail"),stage:"Submitted",verification:""});notify(officer(),"New farmer health report ready for review.");break}
 case "case":{
   allow("health","extension");const c=req(s.cases.find(x=>x.id===i.id),"Case unavailable.");
   ensure(u.role==="health"||s.assignments[c.owner]===actor,"This case is not assigned to you.");
   if(i.stage==="In review"){ensure(c.stage==="Submitted","Only new reports can be opened for review.");c.stage="In review";}
   else if(i.stage==="Referred"){ensure(c.stage==="In review","Review the report before referring it.");c.stage="Referred";}
   else {ensure(u.role==="health"&&i.stage==="Closed"&&["In review","Referred"].includes(c.stage),"An animal health officer must close a reviewed case."); c.stage="Closed";c.verification=label(i,"note");}
   notify(c.owner,"Health report: "+c.stage+".");break;
 }
 case "notice":{allow("health","supervisor");s.notices.unshift({id:id(),area:label(i,"area"),species:i.species==="All"?"All":species(i.species),title:label(i,"title"),text:label(i,"detail"),source:label(i,"source"),state:"Draft"});break}
 case "publish":{allow("supervisor");const n=req(s.notices.find(x=>x.id===i.id&&x.state==="Draft"),"Only draft notices can be published.");n.state="Published";s.users.filter(x=>x.role==="farmer"&&(x.area===n.area||n.area==="All")&&(n.species==="All"||s.animals.some(a=>a.owner===x.id&&a.species===n.species))).forEach(x=>notify(x.id,"New advisory: "+n.title));break}
 case "listing":{
   allow("crop","farmer");const resource=u.role==="crop"?"Feed":i.resource==="Livestock"?"Livestock":"Manure";
   const a=resource==="Livestock"?animal(i.animal):undefined;
   const l=i.id?req(s.listings.find(x=>x.id===i.id&&x.owner===actor),"Listing unavailable."):undefined;
   const next:Listing={id:l?.id??id(),owner:actor,title:label(i,"title"),resource,animal:a?.id??"",quantity:resource==="Livestock"?a?.tag?1:a?.untagged??0:qty(i,"quantity"),unit:resource==="Livestock"?"head":label(i,"unit"),available:true};
   ensure(next.quantity>0,"No active stock is available.");if(l){ensure(l.resource===resource&&l.animal===next.animal,"Create a new listing to change its subject.");ensure(s.exchanges.filter(e=>e.listing===l.id&&e.state==="Accepted").reduce((n,e)=>n+e.quantity,0)<=next.quantity,"Existing accepted requests exceed the new quantity.");Object.assign(l,next)}else {ensure(!a||!s.listings.some(x=>x.available&&x.animal===a.id),"This animal or group is already listed.");s.listings.unshift(next)}break;
 }
 case "withdraw":{const l=req(s.listings.find(x=>x.id===i.id&&x.owner===actor&&x.available),"Listing unavailable.");l.available=false;break}
 case "request":{
   const l=req(s.listings.find(x=>x.id===i.id&&x.available&&x.owner!==actor),"Listing unavailable.");
   ensure((l.resource==="Livestock"&&u.role==="partner")||(l.resource==="Manure"&&u.role==="crop")||(l.resource==="Feed"&&u.role==="farmer"),"This listing is for a different participant.");
   ensure(!s.exchanges.some(e=>e.listing===l.id&&e.from===actor&&["Requested","Accepted"].includes(e.state)),"You already have an open request.");
   const n=qty(i,"quantity");ensure(n<=l.quantity,"Quantity exceeds available stock.");s.exchanges.unshift({id:id(),listing:l.id,from:actor,to:l.owner,quantity:n,state:"Requested"});notify(l.owner,"New request for "+l.title+".");break;
 }
 case "exchange":{
   const e=req(s.exchanges.find(x=>x.id===i.id),"Request unavailable.");const l=req(s.listings.find(x=>x.id===e.listing),"Listing unavailable.");
   const next=i.state;
   if(next==="Cancelled")ensure(e.from===actor&&e.state==="Requested","Only the requester can cancel an open request.");
   else {
     ensure(e.to===actor,"Only the listing owner can manage this request.");
     if(next==="Accepted"){ensure(e.state==="Requested"&&l.available&&e.quantity<=l.quantity-s.exchanges.filter(x=>x.listing===l.id&&x.state==="Accepted").reduce((n,x)=>n+x.quantity,0),"Not enough unreserved quantity.");}
     else if(next==="Declined")ensure(e.state==="Requested","Only pending requests can be declined.");
     else if(next==="Completed"){ensure(e.state==="Accepted","Accept this request first.");if(l.resource!=="Livestock"){ensure(e.quantity<=l.quantity,"Quantity changed.");l.quantity-=e.quantity;l.available=l.quantity>0;}}
     else throw new Error("Invalid status.");
   }
   e.state=next as Exchange["state"];notify(e.from===actor?e.to:e.from,"Request for "+l.title+": "+next+".");break;
 }
 case "pair":{allow("farmer");const a=animal(i.animal),serial=label(i,"serial");ensure(a.tag,"Pair a device to an individually tagged animal.");ensure(!s.devices.some(x=>x.serial.toLowerCase()===serial.toLowerCase()||x.animal===a.id),"Device or animal is already paired.");s.devices.push({id:id(),owner:actor,animal:a.id,serial,points:[]});break}
 case "ping":{allow("farmer");const d=req(s.devices.find(x=>x.id===i.id&&x.owner===actor),"Device unavailable.");animal(d.animal);const last=d.points[d.points.length-1];const outside=i.scenario==="Outside";d.points.push({at:date(),x:outside?80:Math.min(50,(last?.x??20)+6),y:outside?24:Math.max(40,(last?.y??75)-6)});if(outside&&!s.incidents.some(x=>x.animal===d.animal&&x.state==="Open"&&x.reason==="Outside demo boundary")){s.incidents.unshift({id:id(),owner:actor,animal:d.animal,reason:"Outside demo boundary",state:"Open",at:date()});notify(actor,"Demo tracker crossed the boundary.");}break}
 case "missing":{const a=animal(i.animal);ensure(a.tag,"Only an individually tagged animal can be reported missing.");ensure(!s.incidents.some(x=>x.animal===a.id&&x.state==="Open"&&x.reason==="Reported missing"),"A missing report is already open.");s.incidents.unshift({id:id(),owner:actor,animal:a.id,reason:"Reported missing",state:"Open",at:date()});if(s.assignments[actor])notify(s.assignments[actor],"Assigned farmer reported a missing animal.");break}
 case "recover":{const q=req(s.incidents.find(x=>x.id===i.id&&x.state==="Open"&&(x.owner===actor||(u.role==="security"&&s.users.find(f=>f.id===x.owner)?.area===u.area))),"Incident unavailable.");q.state="Recovered";notify(q.owner,"A livestock incident has been resolved.");break}
 case "support":{allow("farmer");const assigned=s.assignments[actor]??"";s.support.unshift({id:id(),owner:actor,detail:label(i,"detail"),assigned,state:"Open",note:""});if(assigned)notify(assigned,"New farmer support request.");break}
 case "visit":{allow("extension","coordinator");const x=req(s.support.find(x=>x.id===i.id&&(x.assigned===actor||u.role==="coordinator")),"Request unavailable.");ensure(x.state!=="Closed","Request is already closed.");const outcome=i.state;if(outcome!=="Scheduled"&&outcome!=="Closed")throw new Error("Choose a valid outcome.");x.state=outcome;x.note=label(i,"note");notify(x.owner,"Extension request: "+x.state+".");break}
 case "assign":{allow("coordinator");const farmer=req(s.users.find(x=>x.role==="farmer"&&x.id===i.farmer&&x.enabled),"Choose an enabled farmer.");const worker=req(s.users.find(x=>x.role==="extension"&&x.id===i.worker&&x.enabled),"Choose an enabled extension worker.");s.assignments[farmer.id]=worker.id;s.support.filter(x=>x.owner===farmer.id&&x.state!=="Closed").forEach(x=>{x.assigned=worker.id});notify(worker.id,"A farmer was assigned to your desk.");break}
 case "access":{allow("admin");const x=req(s.users.find(x=>x.id===i.id&&x.id!==actor),"Account unavailable.");x.enabled=!x.enabled;break}
 case "message":{const recipient=req(s.users.find(x=>x.enabled&&x.id===i.to&&x.id!==actor),"Choose a recipient.");
   const pair=[actor,recipient.id];const linked=s.exchanges.some(x=>pair.includes(x.from)&&pair.includes(x.to))||s.assignments[actor]===recipient.id||s.assignments[recipient.id]===actor||s.support.some(x=>pair.includes(x.owner)&&pair.includes(x.assigned))||(u.role==="health"&&s.cases.some(c=>c.owner===recipient.id))||(recipient.role==="health"&&s.cases.some(c=>c.owner===actor));
   ensure(linked,"Messages require an assigned or shared workflow.");s.messages.unshift({id:id(),from:actor,to:recipient.id,at:date(),text:label(i,"detail")});notify(recipient.id,"You have a new message.");break}
 case "read":{const n=req(s.notifications.find(x=>x.id===i.id&&x.to===actor),"Notification unavailable.");n.read=true;break}
 default:throw new Error("Unknown operation.");
 }
 s.audit.unshift({id:id(),actor,event:action,at:date()});return s;
}
