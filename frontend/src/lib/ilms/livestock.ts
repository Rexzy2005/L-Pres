import { population, speciesList, transition } from "./domain";
import type { Input, State, View } from "./domain";

type Animal = State["animals"][number];
type Entry = State["records"][number];
type AnimalDetails = {
  externalTag?: string; breed?: string; sex?: string; born?: string; acquired?: string;
  weight?: number; cost?: number; purpose?: string; notes?: string; otherSpecies?: string;
  photo?: string; identifierIssuer?: string; lifecycle?: "Permanently lost" | "Transferred out" | "Archived";
};
type RecordDetails = {
  activity: string; effective: string; submittedBy: string; unit?: string;
  species?: string; stock?: string; money?: { direction: "income" | "expense"; total: number; paid: number; currency: "NGN" };
  corrections?: { reason: string; note: string; at: string; actor: string }[];
};
type Stock = { id: string; owner: string; name: string; unit: string; quantity: number; threshold: number };
type Detail = { animals: Record<string,AnimalDetails>; records: Record<string,RecordDetails>; stocks:Stock[]; requests:Record<string,string> };
type Extended = State & { livestockDetail?: Detail };
const empty = ():Detail => ({ animals:{}, records:{}, stocks:[], requests:{} });
const detail = (s:State):Detail => (s as Extended).livestockDetail ?? empty();
const fail = (text:string):never => { throw new Error(text); };
const uid = () => globalThis.crypto.randomUUID();
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
export { localToday };
const trim = (s:string|undefined, length=500) => (s??"").trim().slice(0,length);
const required = (s:string|undefined, label:string) => trim(s) || fail("Enter "+label+".");
const number = (s:string|undefined, label:string, min=0, max=1000000) => {
  const n=Number(required(s,label));
  if(!Number.isFinite(n)||n<min||n>max) fail("Enter a valid "+label+".");
  return n;
};
const count = (s:string|undefined, label:string, min=1) => {
  const n=number(s,label,min);
  if(!Number.isInteger(n))fail("Enter a whole number for "+label+".");
  return n;
};
const date = (s:string|undefined, label:string, allowFuture=false) => {
  const v=required(s,label); const parsed=new Date(v+"T00:00:00Z");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==v||(!allowFuture&&v>localToday())) fail("Choose a valid "+label+".");
  return v;
};
export function minorUnits(s:string|undefined, label:string) {
  const raw=required(s,label);
  if(!/^\d{1,10}(\.\d{1,2})?$/.test(raw))fail("Enter "+label+" in naira, with up to two decimal places.");
  const [naira,kobo=""]=raw.split(".");
  return Number(naira)*100+Number(kobo.padEnd(2,"0"));
}
export const formatNaira = (value:number) => new Intl.NumberFormat("en-NG",{style:"currency",currency:"NGN"}).format(value/100);
export const activities = ["Feeding","Feed purchase","Feed stock opening","Feed stock loss","Expense","Income","Livestock purchase","Livestock sale","Vaccination","Illness","Treatment","Breeding","Birth","Production","Weight","Death","Group movement","Inventory correction"] as const;
export type Activity = (typeof activities)[number];
const stockKinds = ["Feeding","Feed purchase","Feed stock opening","Feed stock loss"];
const financeDirection:Partial<Record<Activity,"income"|"expense">> = {"Feed purchase":"expense",Expense:"expense",Income:"income","Livestock purchase":"expense","Livestock sale":"income",Vaccination:"expense",Treatment:"expense"};
const requiresAnimal = ["Feeding","Livestock purchase","Livestock sale","Vaccination","Illness","Treatment","Breeding","Birth","Production","Weight","Death","Group movement","Inventory correction"];
const legacyKind:Partial<Record<Activity,Entry["kind"]>> = {Feeding:"Feeding","Feed purchase":"Feed purchase",Expense:"Expense",Income:"Income","Livestock purchase":"Acquisition","Livestock sale":"Sale",Vaccination:"Vaccination",Treatment:"Medication",Breeding:"Breeding",Birth:"Birth",Production:"Production",Death:"Mortality"};
export function productionOptions(animal: Animal | undefined) {
  if(!animal) return [];
  return animal.species==="Poultry" ? ["Eggs","Other"] : ["Cattle","Goats","Sheep"].includes(animal.species) ? ["Milk","Other"] : ["Other"];
}
export function scopedLivestockDetail(state:State, data:View) {
  const d=detail(state);
  return { animals:Object.fromEntries(data.animals.map(a=>[a.id,d.animals[a.id]]).filter(([,v])=>Boolean(v))),
    records:Object.fromEntries(data.records.map(r=>[r.id,d.records[r.id]]).filter(([,v])=>Boolean(v))),
    stocks:d.stocks.filter(x=>x.owner===data.user.id), requests:{} } as Detail;
}
export const livestockDetails = (state:State) => detail(state);
export function livestockCount(a:Animal, all:Animal[]) {
  if(a.state!=="active")return 0;
  return a.tag?1:a.untagged+population(all.filter(x=>x.group===a.id));
}
export function stockRows(data:View):Stock[] {
  const own=data.user.id;
  return [{id:"farm-kg",owner:own,name:"General farm feed",unit:"kg",quantity:data.feed[own]??0,threshold:10}, ...detail(data).stocks.filter(s=>s.owner===own)];
}
export function accountTotals(records:Entry[], d:Detail) {
  const result={income:0,expense:0,receivable:0,payable:0};
  for(const r of records){
    const m=d.records[r.id]?.money;
    if(m){ if(m.direction==="income"){result.income+=m.paid;result.receivable+=m.total-m.paid;}else{result.expense+=m.paid;result.payable+=m.total-m.paid;} }
  }
  return result;
}
export function livestockTransition(previous:State,actor:string,action:string,i:Input):State|undefined {
  if(!action.startsWith("livestock:"))return undefined;
  const identity = previous.users.find(u=>u.id===actor&&u.enabled&&u.role==="farmer") ?? fail("This action is only available to the farm owner.");
  if(i.token&&detail(previous).requests[actor+":"+i.token])return previous;
  let s=JSON.parse(JSON.stringify(previous)) as Extended;
  let d=s.livestockDetail ?? empty();
  const at=new Date().toISOString();
  const own=(id:string|undefined,active=true)=>s.animals.find(a=>a.id===id&&a.owner===identity.id&&(!active||a.state==="active")) ?? fail("Choose an eligible animal or group from your farm.");
  const updateAudit=(event:string)=>{s.audit.unshift({id:uid(),actor,event,at});};
  if(action==="livestock:register"){
    const mode=i.mode==="Group"?"Group":"Individual";
    const group=i.group?own(i.group):undefined;
    const species=group?.species??speciesList.find(v=>v===i.species)??fail("Choose a species.");
    const otherSpecies = String(species)==="Other" ? d.animals[group?.id??""]?.otherSpecies ?? required(i.otherSpecies,"the species name") : undefined;
    if(group?.tag|| (group&&mode==="Group"))fail("Choose an existing group to identify or associate an individual.");
    const externalTag=trim(i.externalTag,100);
    const issuer=externalTag ? trim(i.identifierIssuer,100)||"Farm ear tag" : undefined;
    if(externalTag && s.animals.some(a=>(d.animals[a.id]?.externalTag??a.tag).toLowerCase()===externalTag.toLowerCase()&&(d.animals[a.id]?.identifierIssuer??"Farm ear tag").toLowerCase()===issuer?.toLowerCase()))fail("That identifier is already in use.");
    const photo=trim(i.photo,180000);
    if(photo&&!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo))fail("Use a JPEG, PNG or WebP photo under 130 KB.");
    const key=uid();
    const animalId="ILMS-"+key.slice(0,8).toUpperCase();
    const acquisitionSource=i.acquisitionSource==="Born on farm"?"Birth":"Acquisition";
    const cost=trim(i.cost)?minorUnits(i.cost,"acquisition cost"):undefined;
    const acquired=trim(i.acquired)?date(i.acquired,"acquisition date"):undefined;
    const paid=trim(i.paid)&&cost!==undefined?minorUnits(i.paid,"amount paid"):0;
    if(cost!==undefined&&paid>cost)fail("Amount paid cannot exceed acquisition cost.");
    const identify=group&&i.groupPurpose!=="new";
    if(identify && cost!==undefined)fail("Record a purchase separately. Identifying an animal does not create acquisition expense.");
    if(identify){if(group.untagged<1)fail("There are no unidentified animals in this group.");group.untagged--;}
    const newCount=mode==="Group"?count(i.quantity,"number of animals"):0;
    const defaultName=mode==="Group"?species+" group":animalId;
    s.animals.push({id:key,owner:actor,name:trim(i.name,100)||defaultName,species,tag:mode==="Group"?"":(externalTag||animalId),group:group?.id,untagged:newCount,state:"active"});
    d.animals[key]={breed:trim(i.breed),sex:trim(i.sex),born:i.born?date(i.born,"birth date"):undefined,acquired,
      weight:i.weight?number(i.weight,"weight",0.001):undefined,cost,purpose:trim(i.purpose),notes:trim(i.notes),otherSpecies,
      photo:photo||undefined,externalTag:externalTag||undefined,identifierIssuer:issuer};
    const id=uid();
    s.records.unshift({id,owner:actor,at,animal:key,kind:acquisitionSource,quantity:mode==="Group"?newCount:1,amount:cost===undefined?0:cost/100,note:identify?"Individual identified within existing group":"Initial registration"});
    d.records[id]={activity:identify?"Individual identification":"Initial registration",effective:acquired??localToday(),submittedBy:actor,
      money:cost===undefined?undefined:{direction:"expense",total:cost,paid,currency:"NGN"}};
    updateAudit(identify?"Identified existing livestock member":"Registered livestock");
  } else if(action==="livestock:correct-note"){
    const record=s.records.find(r=>r.id===i.id&&r.owner===actor)??fail("Record not found.");
    const reason=required(i.reason,"why a correction is needed"); const note=required(i.note,"the corrected note");
    const current:RecordDetails=d.records[record.id]??{activity:record.kind,effective:record.at.slice(0,10),submittedBy:actor};
    d.records[record.id]={...current,corrections:[...(current.corrections??[]),{reason,note,at,actor}]};
    updateAudit("Added an auditable farm record correction");
  } else if(action==="livestock:record"){
    const activity=activities.find(k=>k===i.activity)??fail("Choose an activity.");
    const effective=date(i.effective,"activity date"); const note=trim(i.note);
    const animal=i.animal||requiresAnimal.includes(activity)?own(i.animal):undefined;
    const amountDirection=financeDirection[activity];
    const total=amountDirection&&trim(i.total)?minorUnits(i.total,"the total value"):undefined;
    if((activity==="Expense"||activity==="Income")&&total===undefined)fail("Enter the total amount.");
    const paid=total===undefined?0:i.payment==="paid"?total:i.payment==="partial"?minorUnits(i.paid,"the amount exchanged"):0;
    if(total!==undefined&&paid>total)fail("The amount exchanged cannot exceed the total.");
    if(i.payment==="partial"&&(!total||paid===0||paid===total))fail("A partial payment must be more than zero and less than the total.");
    if(activity==="Livestock sale"&&i.completed!=="yes")fail("Confirm the sale is complete before recording it.");
    const due=activity==="Vaccination"&&i.due?date(i.due,"follow-up date",true):undefined;
    if(due&&due<effective)fail("The follow-up date must be on or after the activity.");
    const active=s.incidents.some(x=>x.animal===animal?.id&&x.state==="Open");
    if(activity==="Livestock sale"&&active)fail("Resolve the missing livestock report before confirming a sale.");
    let unit=trim(i.unit,30); let quantity=1; let stock:string|undefined; let kind:Entry["kind"]=legacyKind[activity]??"Production";
    let entryNote=note;
    if(activity==="Group movement"){
      if(!animal)fail("Choose the source animal or group.");
      const a=animal as Animal; const target=own(i.target);
      if(a.id===target.id||a.species!==target.species||target.tag)fail("Choose a different group of the same species.");
      if(a.tag){ if(a.group===target.id)fail("This animal is already in the group."); a.group=target.id; }
      else {quantity=count(i.quantity,"animals moved");if(quantity>a.untagged)fail("There are not enough unidentified animals in that group.");a.untagged-=quantity;target.untagged+=quantity;}
      entryNote="Moved to "+target.name+(note?" · "+note:"");
    } else if(activity==="Inventory correction"){
      entryNote=required(i.note,"a correction reason");
      const a=animal as Animal;
      if(a.tag)fail("Individual lifecycle corrections require authorized review. Use a group correction for unidentified head counts.");
      quantity=count(i.quantity,"number of animals changed")*(i.adjustment==="remove"?-1:1);
      if(a.untagged+quantity<0)fail("A correction cannot leave a negative group count.");
      a.untagged+=quantity;
    } else if(stockKinds.includes(activity)){
      quantity=number(i.quantity,"feed quantity",0.001);
      if(activity==="Feeding"&&i.stock==="non-stock"){
        entryNote="Non-stock feeding"+(note?" · "+note:"");
      }else{
        stock=i.stock||"farm-kg";
        let row:Stock;
        if(stock==="new"){
          if(activity==="Feeding"||activity==="Feed stock loss")fail("Choose an existing feed item.");
          row={id:uid(),owner:actor,name:required(i.stockName,"the feed name"),unit:required(i.unit,"the feed unit"),quantity:0,threshold:i.threshold?number(i.threshold,"low-stock threshold"):0};
          if(d.stocks.some(x=>x.owner===actor&&x.name.toLowerCase()===row.name.toLowerCase()&&x.unit===row.unit))fail("That feed item already exists.");
          d.stocks.push(row);stock=row.id;
        }else if(stock==="farm-kg")row={id:stock,owner:actor,name:"General farm feed",unit:"kg",quantity:s.feed[actor]??0,threshold:10};
        else row=d.stocks.find(r=>r.id===stock&&r.owner===actor)??fail("Choose a feed item from your farm.");
        const change=activity==="Feeding"||activity==="Feed stock loss"?-quantity:quantity;
        const next=Math.round((row.quantity+change)*1000)/1000;
        if(next<0)fail("Not enough stock for this activity. Record a missing purchase or an authorized correction first.");
        if(stock==="farm-kg")s.feed[actor]=next;else row.quantity=next;
        unit=row.unit;
        entryNote=row.name+(note?" · "+note:"");
      }
    }else if(activity==="Illness"){
      entryNote=required(i.note,"what you observed");
      const next=transition(s,actor,"report",{animal:animal?.id??"",detail:entryNote}) as Extended;
      s=next;d=next.livestockDetail??d;kind="Medication";
    }else if(activity==="Weight"){
      quantity=number(i.quantity,"weight in kilograms",0.001);
    }else if(activity==="Production"){
      const selected=productionOptions(animal).find(o=>o===i.production)??fail("Choose an applicable production type.");
      if(selected==="Other")required(i.unit,"the production unit");
      quantity=number(i.quantity,"production quantity",0.001);
      entryNote=selected+(note?" · "+note:"");
    }else if(legacyKind[activity]){
      const a=animal;
      const movement=["Birth","Livestock purchase","Livestock sale","Death"].includes(activity);
      if(movement){
        quantity=count(i.quantity,"number of animals");
        if((activity==="Birth"||activity==="Livestock purchase")&&a?.tag)fail("Add a new individual from Livestock or record against a group.");
        const next=transition(s,actor,"record",{animal:a?.id??"",kind,quantity:String(quantity),note,amount:"0"}) as Extended;
        s=next;d=next.livestockDetail??d;s.records.shift();
      }
    }
    const id=uid();
    s.records.unshift({id,owner:actor,at,animal:animal?.id??"",kind,quantity,amount:total===undefined?0:total/100,note:entryNote,due});
    d.records[id]={activity,effective,submittedBy:actor,unit:activity==="Weight"?"kg":activity==="Production"?(i.production==="Eggs"?"eggs":i.production==="Milk"?"litres":unit):unit||undefined,
      species:animal?.species??(speciesList.find(v=>v===i.species)||undefined),stock,money:total===undefined||!amountDirection?undefined:{total,paid,direction:amountDirection,currency:"NGN"}};
    updateAudit("Recorded "+activity.toLowerCase());
  } else fail("Unknown farm operation.");
  if(i.token)d.requests[actor+":"+i.token]=at;
  s.livestockDetail=d;
  return s;
}
