import { population, type Input, type State, type View } from "./domain";
import { livestockDetails, stockRows } from "./livestock";

export const REPORT_TYPES = [
  { value:"population", label:"Livestock population" },
  { value:"activity", label:"Livestock activity" },
  { value:"health", label:"Health and vaccination" },
  { value:"feed", label:"Feeding and inventory" },
  { value:"production", label:"Production" },
  { value:"finance", label:"Income and expenses" },
] as const;
export const EVIDENCE_OPTIONS = [
  { value:"", label:"All evidence" },
  { value:"reported", label:"Reported, not verified" },
  { value:"verified", label:"Institutionally verified records" },
] as const;
export type ReportQuery = { type:string; from:string; to:string; area:string; evidence:string };
type Record = State["records"][number];
type RecordedReview = {at:string; reviewer:string; reference:string; revision:string};
type EvidenceStore = { [id:string]: RecordedReview };
type StateWithReviews = State & { reportEvidence?:EvidenceStore };
type Row = (string|number)[];
export type ReportDocument = { name:string; stats:{label:string;value:string|number}[]; headers:string[]; rows:Row[]; summaryHeaders:string[]; summaryRows:Row[]; note:string };
const label = (t:string)=>REPORT_TYPES.find(x=>x.value===t)?.label;
const today = () => {
  const parts=new Intl.DateTimeFormat("en-NG",{year:"numeric",month:"2-digit",day:"2-digit",timeZone:"Africa/Lagos"}).formatToParts(new Date());
  return ["year","month","day"].map(t=>parts.find(p=>p.type===t)?.value).join("-");
};
const activityDate = (r:Record,m:ReturnType<typeof livestockDetails>["records"][string]|undefined) => m?.effective??r.at.slice(0,10);
const NO_REPORT_HISTORY="This is today's inventory, not a historical balance. Date filters apply only to recorded movements below.";
const MOVEMENTS=["Acquisition","Initial registration","Birth","Mortality","Death","Sale","Livestock sale","Livestock purchase","Group movement","Inventory correction"];
const HEALTH=["Vaccination","Illness","Medication","Treatment","Mortality","Death"];
const FEED=["Feeding","Feed purchase","Feed stock opening","Feed stock loss"];
const DATE_INPUT=/^\d{4}-\d{2}-\d{2}$/;
const numberFormat=new Intl.NumberFormat("en-NG",{maximumFractionDigits:3});
const stat=(label:string,value:string|number)=>({label,value});

function revision(source:State,entry:Record){
  const m=livestockDetails(source).records[entry.id];
  return JSON.stringify([entry.at,entry.kind,entry.quantity,entry.amount,entry.note,entry.due,m?.activity,m?.effective,m?.submittedBy,m?.unit,m?.money,m?.corrections?.at(-1)]);
}
function reviewMap(s:State){ return (s as StateWithReviews).reportEvidence??{}; }
export function scopeReportEvidence(state:State,data:View):EvidenceStore{
  const found:EvidenceStore={};
  for(const record of data.records){
    const review=reviewMap(state)[record.id];
    if(review && review.revision===revision(state,record))found[record.id]=review;
  }
  return found;
}

function validDate(value:string){
  if(!DATE_INPUT.test(value))return false;
  const parsed=new Date(value+"T00:00:00.000Z");
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}
export function reportError(query:ReportQuery){
  if(!label(query.type))return "Choose a report type.";
  if((query.from&&!validDate(query.from))||(query.to&&!validDate(query.to)))return "Choose valid dates.";
  if(query.from&&query.to&&query.to<query.from)return "The end date must be on or after the start date.";
  if(!EVIDENCE_OPTIONS.some(x=>x.value===query.evidence))return "Choose an evidence filter.";
  return "";
}
export function reportTransition(state:State,actor:string,action:string,input:Input,canAccessOwner:(id:string)=>boolean):State|undefined{
  if(action!=="report.verify"&&action!=="report.export")return undefined;
  const user=state.users.find(x=>x.id===actor&&x.enabled);
  if(!user||!["farmer","supervisor"].includes(user.role))throw Error("This role cannot access report actions.");
  const next=structuredClone(state) as StateWithReviews;
  const at=new Date().toISOString();
  let event:string;
  if(action==="report.verify"){
    if(user.role!=="supervisor")throw Error("Only authorized institutional reviewers can verify farm records.");
    const record=state.records.find(r=>r.id===input.id);
    if(!record||!canAccessOwner(record.owner))throw Error("This record is outside your authorized scope.");
    const reference=(input.reference??"").trim();
    if(reference.length<3||reference.length>120)throw Error("Enter an evidence reference of 3 to 120 characters.");
    next.reportEvidence??={};
    next.reportEvidence[record.id]={at,reviewer:actor,reference,revision:revision(state,record)};
    event="Verified specific farm record "+record.id.slice(0,12);
  } else {
    const query={type:input.type??"",from:input.from??"",to:input.to??"",evidence:input.evidence??"",area:input.area??""};
    const error=reportError(query);
    if(error)throw Error(error);
    if(user.role==="farmer"&&query.area)throw Error("Farm exports cannot select a jurisdiction.");
    if(query.area&&!state.users.some(u=>u.area===query.area&&canAccessOwner(u.id)))throw Error("This reporting area is outside your scope.");
    event=[user.role==="supervisor"?"Exported aggregate report":"Exported own farm report",label(query.type),
      query.from||"Any start",query.to||"Any end",query.area||"All authorized",query.evidence||"All evidence"].join(" · ");
  }
  next.audit.unshift({id:crypto.randomUUID(),actor,event,at});
  return next;
}

export function reportInputs(data:View,query:ReportQuery,institution:boolean){
  const d=livestockDetails(data), visible=reviewMap(data);
  const matchesOwner=(owner:string)=>institution
    ? !!query.area ? data.users.some(x=>x.id===owner&&x.area===query.area):true
    : owner===data.user.id;
  const reports=data.records.filter(r=>matchesOwner(r.owner)).flatMap(r=>{
    const m=d.records[r.id], date=activityDate(r,m);
    if((query.from&&date<query.from)||(query.to&&date>query.to))return [];
    const evidence=visible[r.id];
    const isVerified=!!evidence && evidence.revision===revision(data,r);
    if((query.evidence==="verified"&&!isVerified)||(query.evidence==="reported"&&isVerified))return [];
    const animal=data.animals.find(a=>a.id===r.animal);
    const activity=m?.activity??r.kind;
    const recordedDirection = ["Sale","Income"].includes(r.kind)?"income":["Feed purchase","Acquisition","Expense"].includes(r.kind)?"expense":undefined;
    const historicalMoney = !m?.money&&recordedDirection&&Number.isFinite(r.amount)&&r.amount>0
      ? {direction:recordedDirection, total:Math.round(r.amount*100), paid:undefined, currency:"NGN"} : undefined;
    return [{id:r.id,at:r.at,date,activity,
      subject:animal?.name??"Whole farm",species:m?.species??animal?.species??"Unspecified",
      quantity:r.quantity,unit:m?.unit??(FEED.includes(activity)&&!m?"kg":""),
      notes:m?.corrections?.at(-1)?.note??r.note,
      source:m?.submittedBy&&m.submittedBy!==r.owner?"Recorded on behalf of farmer":"Farmer reported",
      evidence:isVerified?evidence:undefined,money:m?.money??historicalMoney,due:r.due}];
  }).sort((a,b)=>b.date.localeCompare(a.date)||b.at.localeCompare(a.at));
  return {animals:data.animals.filter(a=>matchesOwner(a.owner)),reports};
}
export function reportAreas(data:View){
  const owners=new Set([...data.records.map(x=>x.owner),...data.animals.map(x=>x.owner)]);
  return Array.from(new Set(data.users.filter(x=>(owners.has(x.id)||x.area===data.user.area)&&x.area!=="Unassigned").map(x=>x.area))).sort();
}
export const reportEvidenceLabel = (value:{evidence?:RecordedReview;source:string}) => value.evidence?"Institutionally verified":value.source+" · not verified";

export function buildReport(data:View,query:ReportQuery,institution=false):ReportDocument{
  const {animals,reports}=reportInputs(data,query,institution);
  const selected=reports.filter(r=>query.type==="activity"||(query.type==="population"&&MOVEMENTS.includes(r.activity))
    ||(query.type==="health"&&HEALTH.includes(r.activity))||(query.type==="feed"&&FEED.includes(r.activity))
    ||(query.type==="production"&&r.activity==="Production")||(query.type==="finance"&&!!r.money));
  const verified=selected.filter(r=>r.evidence).length;
  const stats=[stat("Records in range",selected.length),stat("Verified records",verified),stat("Not verified",selected.length-verified)];
  let summaryHeaders:string[]=[];
  let summaryRows:Row[]=[];
  let note=institution?"Aggregated records only. Private livestock and farmer details are not included in the export.":"Only specific records reviewed by an authorized officer are marked verified.";
  if(query.type==="population"){
    note=NO_REPORT_HISTORY;
    if(!query.evidence){
      const species=Array.from(new Set(animals.map(a=>a.species))).sort();
      summaryHeaders=["Current species", "Active head (not individually verified)", "Reported scope"];
      summaryRows=species.map(kind=>[kind,population(animals.filter(a=>a.species===kind)),"Current inventory"]);
      stats.unshift(stat("Current active head",population(animals)));
    }else note+=" Current totals are omitted while an evidence filter is applied.";
  } else if(query.type==="health"){
    stats.push(stat("Vaccinations logged",selected.filter(r=>r.activity==="Vaccination").length),
      stat("Overdue vaccination follow-ups",selected.filter(r=>r.activity==="Vaccination"&&r.due&&r.due<today()).length));
  } else if(query.type==="feed"||query.type==="production"){
    const totals=new Map<string,{label:string;unit:string;amount:number}>();
    for(const r of selected){
      if(!r.unit)continue;
      const category=query.type==="feed"?r.activity:r.species;
      const key=category+"|"+r.unit;
      totals.set(key,{label:category,unit:r.unit,amount:(totals.get(key)?.amount??0)+r.quantity});
    }
    summaryHeaders=[query.type==="feed"?"Feed movement":"Production species","Unit","Recorded quantity"];
    summaryRows=Array.from(totals.values()).map(x=>[x.label,x.unit,Number(x.amount.toFixed(3))]);
    note+=" Quantities are kept separate by unit. Entries without a unit are not added to totals.";
    if(query.type==="feed"&&!institution&&!query.evidence){
      stockRows(data).forEach(x=>summaryRows.push(["Current inventory: "+x.name,x.unit,x.quantity]));
      note+=" Current stock is shown separately from dated movements.";
    }
  } else if(query.type==="finance"){
    const money={received:0,paid:0,toReceive:0,toPay:0,unknown:0};
    for(const r of selected){
      const m=r.money!;
      if(m.paid===undefined){money.unknown+=m.total;continue;}
      if(m.direction==="income"){ money.received+=m.paid;money.toReceive+=m.total-m.paid; }
      else {money.paid+=m.paid;money.toPay+=m.total-m.paid;}
    }
    summaryHeaders=["Cash and outstanding", "Amount (NGN)"];
    summaryRows=[["Received",money.received/100],["Paid",money.paid/100],["Outstanding to receive",money.toReceive/100],["Outstanding to pay",money.toPay/100],["Net cash recorded",(money.received-money.paid)/100],["Transaction value with unknown settlement",money.unknown/100]];
    note+=" These are recorded transactions, not a bank balance or audited profit.";
  }
  let headers:string[],rows:Row[];
  if(institution){
    const rowsByActivity=new Map<string,{activity:string;verified:number;unverified:number}>();
    for(const r of selected){
      const aggregate=rowsByActivity.get(r.activity)??{activity:r.activity,verified:0,unverified:0};
      if(r.evidence)aggregate.verified++;else aggregate.unverified++;
      rowsByActivity.set(r.activity,aggregate);
    }
    headers=["Activity","Institutionally verified records","Reported records (not verified)"];
    rows=Array.from(rowsByActivity.values()).sort((a,b)=>a.activity.localeCompare(b.activity)).map(x=>[x.activity,x.verified,x.unverified]);
  }else{
    headers=["Activity date","Activity","Subject","Quantity","Unit","Evidence","Verification reference","Verified at","Notes",...(query.type==="health"?["Follow-up due"]:[]),...(query.type==="finance"?["Value (NGN)","Exchanged (NGN)","Outstanding (NGN)"]:[])];
    rows=selected.map(r=>[r.date,r.activity,r.subject,r.quantity,r.unit,reportEvidenceLabel(r),r.evidence?.reference??"",r.evidence?.at??"",r.notes,...(query.type==="health"?[r.due??""]:[]),...(query.type==="finance"?[r.money!.total/100,r.money!.paid===undefined?"Not recorded":r.money!.paid/100,r.money!.paid===undefined?"Not recorded":(r.money!.total-r.money!.paid)/100]:[])]);
  }
  return {name:label(query.type)??"Report",stats,headers,rows,summaryHeaders,summaryRows,note};
}
export function safeCsv(rows:Row[]):string{
  const safe=(value:string|number)=>{
    const text=String(value);
    const guarded=typeof value==="string"&&(/^[\t\r\n]/.test(text)||/^[\s\uFEFF]*[=+\-@＝＋－＠]/.test(text))?"'"+text:text;
    return '"'+guarded.replace(/"/g,'""')+'"';
  };
  return rows.map(r=>r.map(safe).join(",")).join("\r\n");
}
export function reportCsv(report:ReportDocument,query:ReportQuery):string{
  return "\uFEFF"+safeCsv([["Report",report.name],["Date range",query.from||"Any start",query.to||"Any end"],
    ["Area",query.area||"Authorized scope"],["Evidence",EVIDENCE_OPTIONS.find(x=>x.value===query.evidence)?.label??""],["Basis",report.note],
    [],["Indicator","Value"],...report.stats.map(x=>[x.label,x.value]),[],...(report.summaryRows.length?[report.summaryHeaders,...report.summaryRows,[]]:[]),report.headers,...report.rows]);
}
export const formatReportCell=(cell:string|number)=>typeof cell==="number"?numberFormat.format(cell):cell||"Not available";
