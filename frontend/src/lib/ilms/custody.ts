import type { Input,State } from "./domain";

type Offer={id:string;from:string;to:string;animal:string;name:string;species:string;quantity:number;stage:"Pending"|"Recorded"|"Declined"|"Cancelled";at:string;closed?:string;note?:string;receivedAnimal?:string};
type Custody={receiving:Record<string,{code:string;expires:number}>;offers:Offer[]};
type Extended=State&{custody?:Custody};
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const fresh=():Custody=>({receiving:{},offers:[]});
function guard(value:unknown,message:string):asserts value{if(!value)throw Error(message)}

export function custodyTransition(previous:State,actor:string,action:string,input:Input):State|undefined{
 if(!action.startsWith("custody."))return;
 const s=structuredClone(previous) as Extended;
 const access=s.users.find(u=>u.id===actor&&u.enabled&&u.role==="farmer");
 guard(access,"Only a livestock farm owner can manage custody.");
 const data=s.custody??=fresh();
 const notify=(to:string,text:string)=>s.notifications.unshift({id:id(),to,at:now(),text,read:false});
 if(action==="custody.code"){
  data.receiving[actor]={code:id().replace(/-/g,"").slice(0,12).toUpperCase(),expires:Date.now()+24*60*60*1000};
 }else if(action==="custody.offer"){
  const entry=Object.entries(data.receiving).find(([owner,c])=>owner!==actor&&c.code===(input.code??"").trim().toUpperCase()&&c.expires>Date.now());
  guard(entry,"This receiving code is invalid or expired.");
  const [to]=entry;
  const receiver=s.users.find(u=>u.id===to&&u.role==="farmer"&&u.enabled);
  guard(receiver,"This receiving farm is not available.");
  const animal=s.animals.find(a=>a.id===input.animal&&a.owner===actor&&a.state==="active");
  guard(animal,"Choose an active animal or group.");
  const quantity=Number(input.quantity||"1");
  guard(Number.isInteger(quantity)&&quantity>=1&&quantity<=(animal.tag?1:animal.untagged),"Enter a quantity within the available, eligible livestock. Identified group members must transfer individually.");
  guard(!s.incidents.some(x=>x.animal===animal.id&&x.state==="Open"),"Resolve the open security incident before transferring custody.");
  guard(!data.offers.some(o=>o.animal===animal.id&&o.stage==="Pending"),"A transfer is already awaiting confirmation.");
  const offer:Offer={id:id(),from:actor,to,animal:animal.id,name:animal.name,species:animal.species,quantity,stage:"Pending",at:now()};
  data.offers.unshift(offer);delete data.receiving[to];notify(to,"A livestock custody request is awaiting your confirmation.");
 }else{
  const offer=data.offers.find(o=>o.id===input.id&&(o.from===actor||o.to===actor));
  guard(offer&&offer.stage==="Pending","This custody request is not open.");
  if(action==="custody.cancel"){guard(offer.from===actor,"Only the sending farm can cancel.");offer.stage="Cancelled";}
  else if(action==="custody.decline"){guard(offer.to===actor,"Only the receiving farm can decline.");offer.stage="Declined";}
  else if(action==="custody.accept"){
   guard(offer.to===actor,"Only the receiving farm can accept.");
   const animal=s.animals.find(a=>a.id===offer.animal&&a.owner===offer.from&&a.state==="active");
   guard(animal,"This animal is no longer eligible for transfer.");
   guard(!s.incidents.some(x=>x.animal===animal.id&&x.state==="Open"),"Resolve the open security incident before accepting.");
   const quantity=offer.quantity??1;
   guard(quantity<=(animal.tag?1:animal.untagged),"The sending farm no longer has enough eligible livestock.");
   const renewed={...animal,id:id(),owner:actor,group:undefined,untagged:animal.tag?0:quantity};
   if(animal.tag)animal.state="transferred";
   else animal.untagged-=quantity;
   s.animals.push(renewed);
   offer.receivedAnimal=renewed.id;offer.stage="Recorded";
   s.listings.filter(l=>l.animal===animal.id).forEach(l=>{l.available=false;});
   s.records.unshift({id:id(),owner:actor,animal:renewed.id,kind:"Acquisition",at:now(),quantity,amount:0,note:"Received through an approved livestock custody transfer."});
   s.records.unshift({id:id(),owner:offer.from,animal:animal.id,kind:"Acquisition",at:now(),quantity,amount:0,note:"Custody transferred to the receiving farm. This is not a sale."});
  }else throw Error("Unknown custody action.");
  offer.closed=now();offer.note=input.note?.trim().slice(0,300);
  notify(offer.from===actor?offer.to:offer.from,"Livestock custody request: "+offer.stage.toLowerCase()+".");
 }
 s.audit.unshift({id:id(),actor,event:action,at:now()});return s;
}
export function custodyView(state:State,actor:string){
 const user=state.users.find(x=>x.id===actor&&x.role==="farmer"&&x.enabled);
 const d=(state as Extended).custody??fresh();
 const receiving=d.receiving[actor];
 return {code:user&&receiving&&receiving.expires>Date.now()?receiving.code:undefined,offers:user?d.offers.filter(o=>o.to===actor||o.from===actor).map(o=>({...o,counterparty:state.users.find(u=>u.id===(o.to===actor?o.from:o.to))?.farm||"Livestock farm"})):[]};
}
export type CustodyView=ReturnType<typeof custodyView>;
