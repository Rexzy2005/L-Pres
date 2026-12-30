"use client";
import { useEffect,useRef,useState } from "react";
import Link from "next/link";
import { ArrowRight, Box, Flag, Image as ImageIcon, Search, Store } from "lucide-react";
import { Select } from "@/components/ilms/select";
import {live,liveBlob,liveDownload,liveUpload,type LiveActor} from "@/lib/ilms-live-client";
import {AccessLive,OrganizationsLive} from "./trade-admin";
import {Action,Badge,Card,Field,Notice,Pager,box,day,grid,input,n,ngn,options,optional,places,primary,query,read,secondary,useData,words,type Page} from "./trade-common";

type Resource="feed"|"manure"|"livestock";
type Listing={id:string;owner_id:string;title:string;resource:Resource;category:string;unit:string;district:string;location:string;condition:string;description?:string|null;photo_id?:string|null;asking_price?:string|number|null;offered:string|number;reserved:string|number;completed:string|number;available:string|number;status:string;catalogue_visible:boolean};
type Engagement={id:string;listing_id:string;listing_title?:string;requester_id:string;quantity:string|number;completed_quantity?:string|number|null;amount?:string|number|null;paid?:string|number|null;message?:string|null;terms?:string|null;record_id?:string|null;status:string;created_at:string};
type Complaint={id:string;listing_id:string;listing_title?:string;category:string;detail:string;district:string;status:string;reporter_id:string;respondent_id:string;reply_requested:boolean;created_at:string;updates?:{id:string;action:string;note:string;created_at:string}[]};
type Farm={id:string;owner_id:string;name:string;active:boolean;farm_type:string};
type Animal={id:string;farm_id:string;name:string;species:string;kind:string;status:string;unidentified_count:number};
type View="discover"|"mine"|"engagements";
const complaintReasons=[{value:"misleading_listing",label:"Misleading listing"},{value:"unavailable_resource",label:"Unavailable livestock or resource"},{value:"exchange_disagreement",label:"Exchange disagreement"},{value:"unsafe_conduct",label:"Unsafe or inappropriate conduct"},{value:"other",label:"Other concern"}];
const roles = {farmer:"livestock-farmer",crop:"crop-farmer",partner:"market-partner"};
const canReview=(actor:LiveActor)=>["supervisor","value"].includes(actor.domainRole??"")||actor.permissions.includes("moderate-market");
const isParticipant=(actor:LiveActor)=>[roles.farmer,roles.crop,roles.partner].includes(actor.role);
const inApp=(path:string,key:string,value:string)=>path+"?"+query({[key]:value});

function ReportForm({listing,engagement,onDone}:{listing:string;engagement?:string;onDone?:()=>void}){
 return <details className="rounded-lg bg-amber-50 px-3 py-2"><summary className="cursor-pointer text-sm font-semibold text-amber-900"><Flag size={14} className="mr-1 inline" aria-hidden/>{engagement?"Report an exchange issue":"Report this listing"}</summary>
 <div className="mt-3"><Action label="Submit report" run={d=>live("/trade/complaints",{method:"POST",data:{listing_id:listing,engagement_id:engagement??null,category:read(d,"category"),detail:read(d,"detail")}})} onDone={onDone}><Select name="category" label="Reason" options={complaintReasons} required/><Field label="What happened?"><textarea className={input} name="detail" maxLength={1200} rows={3} required/></Field></Action></div></details>;
}

function ComplaintsLive({actor}:{actor:LiveActor}){
 const [version,bump]=useState(0),[status,setStatus]=useState(""),[offset,setOffset]=useState(0),[selected,setSelected]=useState("");
 useEffect(()=>{const v=new URLSearchParams(window.location.search).get("complaint");if(v)setSelected(v);},[]);
 const reports=useData<Page<Complaint>>("/trade/complaints?"+query({status,offset}),version);
 const detail=useData<Complaint>(selected?"/trade/complaints/"+selected:null,version);
 const reviewed=canReview(actor);
 const c=detail.data;
 const open=c&&["submitted","in_review"].includes(c.status);
 return <div className="grid gap-4">
 <Card title={reviewed?"Listing and exchange complaints":"Your exchange reports"} description={reviewed?"Inspect complaints within your authorized jurisdiction, request a response, and record a resolution.":"Track the listing and exchange issues you reported, or respond when a reviewer asks you to."}>
  <Select label="Filter by status" value={status} onValueChange={s=>{setStatus(s);setOffset(0);}} options={[{value:"",label:"All statuses"},...options(["submitted","in_review","resolved","dismissed"])]}/>
  <div className="mt-3"><Notice {...reports} empty={reports.data?.items.length===0?"No complaints were returned.":undefined}/></div>
  <div className="grid gap-2">{(reports.data?.items??[]).map(r=><button type="button" key={r.id} onClick={()=>setSelected(r.id)} aria-pressed={selected===r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#f3f6f1] p-3 text-left hover:bg-[#dceade] aria-pressed:bg-[#cce6d3]"><span><strong className="block text-sm">{r.listing_title??words(r.category)}</strong><span className="text-xs text-[#49624d]">{r.district} · {day(r.created_at)}</span></span><Badge value={r.status}/></button>)}</div>
  <Pager offset={offset} length={reports.data?.items.length??0} change={setOffset}/>
 </Card>
 {selected&&<Card title="Complaint detail"><Notice {...detail}/>{c&&<div className="grid gap-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{words(c.category)}</strong><Badge value={c.status}/></div><p className="whitespace-pre-wrap break-words text-sm">{c.detail}</p>
  {c.updates?.length?<ol className="grid gap-2">{c.updates.map(u=><li className="rounded-lg bg-[#f2f6f1] p-3 text-sm" key={u.id}><strong>{words(u.action)}</strong><p className="whitespace-pre-wrap break-words">{u.note}</p><span className="text-xs text-[#49624d]">{day(u.created_at)}</span></li>)}</ol>:<Notice empty="No responses or decisions have been recorded."/>}
  {open&&reviewed&&<Action label="Save review" run={d=>live("/trade/complaints/"+c.id+"/updates",{method:"POST",data:{action:read(d,"action"),note:read(d,"note")}})} onDone={()=>bump(v=>v+1)}><Select label="Review action" name="action" options={[{value:"review",label:"Start or continue review"},{value:"request_reply",label:"Request other participant’s reply"},{value:"resolve",label:"Resolve"},{value:"dismiss",label:"Dismiss"}]} required/><Field label="Review note"><textarea className={input} name="note" maxLength={1200} rows={3} required/></Field></Action>}
  {open&&(c.reporter_id===actor.id||c.respondent_id===actor.id&&c.reply_requested)&&<Action label="Send reply" run={d=>live("/trade/complaints/"+c.id+"/updates",{method:"POST",data:{action:"reply",note:read(d,"note")}})} onDone={()=>bump(v=>v+1)}><Field label="Response"><textarea className={input} name="note" maxLength={1200} rows={3} required/></Field></Action>}
 </div>}</Card>}
 </div>;
}

function ListingForm({actor,market,existing,onDone}:{actor:LiveActor;market:boolean;existing?:Listing;onDone:(id:string)=>void}){
 const [resource,setResource]=useState<Resource>(existing?.resource??(market?"livestock":actor.role===roles.crop?"feed":"manure"));
 const farm=useData<Farm[]>(market&&!existing?"/farms":null);
 const animals=useData<Animal[]>(market&&!existing?"/animals":null);
 const farmIds=new Set((farm.data??[]).filter(f=>f.owner_id===actor.id&&f.active).map(f=>f.id));
 const eligible=(animals.data??[]).filter(a=>farmIds.has(a.farm_id)&&a.status==="active"&&(a.kind==="individual"||a.unidentified_count>0));
 const districts=actor.jurisdiction?.length?actor.jurisdiction:actor.lga?[actor.lga]:[];
 return <Card title={existing?"Edit listing":"Create listing"} description={existing?"Listing type, unit, and the associated livestock cannot be changed here.":"New listings start as drafts. Review your details and sharing preferences before publishing."}>
  <Action label={existing?"Save changes":"Create draft"} run={async d=>{
   const common={title:read(d,"title"),category:read(d,"category"),location:read(d,"location"),condition:read(d,"condition"),description:optional(d,"description"),quantity:read(d,"quantity"),asking_price:optional(d,"asking_price"),catalogue_visible:d.has("catalogue_visible")};
   const saved=existing?await live<Listing>("/trade/listings/"+existing.id,{method:"PATCH",data:{...common,photo_id:existing.photo_id??null}}):await live<Listing>("/trade/listings",{method:"POST",data:{...common,resource,unit:market?"head":read(d,"unit"),district:read(d,"district"),animal_id:market?read(d,"animal"):null}});
   onDone(saved.id);
  }}>
   <div className={grid}>
    <Field label="Listing title"><input className={input} name="title" defaultValue={existing?.title} maxLength={150} required/></Field>
    {!existing&&!market&&actor.role===roles.farmer&&<Select label="Resource" value={resource} onValueChange={s=>setResource(s as Resource)} options={options(["manure","feed"])}/>}
    {market&&!existing&&<><Notice error={animals.error??farm.error} loading={animals.loading||farm.loading}/><Select label="Registered livestock" name="animal" options={eligible.map(a=>({value:a.id,label:a.name+" · "+words(a.species)+" · "+(a.kind==="individual"?1:a.unidentified_count)+" head"}))} required/></>}
    <Field label={market?"Livestock category":"Resource category"}><input className={input} name="category" defaultValue={existing?.category} maxLength={100} placeholder={market?"For example, goats":resource==="manure"?"For example, processed poultry manure":"For example, groundnut haulms"} required/></Field>
    <Field label={existing?"Quantity still offered, including reservations":"Offered quantity"}><input className={input} name="quantity" type="number" min={market?1:0.01} step={market?1:0.01} defaultValue={existing?Math.max(0,n(existing.offered)-n(existing.completed)):undefined} required/></Field>
    {!market&&!existing&&<Select label="Unit" name="unit" options={options(["kg","bags","bales","tonnes"])} defaultValue="kg" required/>}
    {!existing&&<Select label="Jurisdiction" name="district" options={options(districts)} defaultValue={actor.lga??""} required/>}
    <Field label="General location (no precise address)"><input className={input} name="location" defaultValue={existing?.location} maxLength={150} required/></Field>
    <Field label="Asking price per unit (₦, optional)"><input className={input} name="asking_price" type="number" min="0" step=".01" defaultValue={existing?.asking_price??undefined}/></Field>
   </div>
   <label className="flex items-start gap-3 rounded-lg bg-[#edf3eb] p-3.5 text-sm">
    <input type="checkbox" name="catalogue_visible" defaultChecked={existing?.catalogue_visible ?? false} className="mt-1 size-4 accent-[#244a35]"/>
    <span><strong className="block font-semibold text-[#244a35]">Show in the public marketplace</strong><span className="block text-[#49624d]">Shares the product title, type, available quantity and asking price. Keep contact and location details out of the title.</span></span>
   </label>
   <Field label={resource==="manure"?"Processing and current condition":"Condition and storage or care"}><textarea className={input} name="condition" maxLength={1200} rows={2} defaultValue={existing?.condition} required/></Field>
   <Field label="Additional details (optional)"><textarea className={input} name="description" maxLength={2000} rows={3} defaultValue={existing?.description??undefined}/></Field>
  </Action>
 </Card>;
}

function ListingImage({item}:{item:Listing}){
 const container=useRef<HTMLDivElement>(null);
 const [current,setCurrent]=useState<{id:string;url?:string;unavailable?:boolean}|null>(null);
 const photo=item.photo_id;
 useEffect(()=>{
  if(!photo)return;
  let active=true,started=false,temporary="";
  const load=()=>{
   if(started)return;started=true;
   liveBlob("/files/"+photo+"/download").then(blob=>{
    if(!active)return;
    if(!["image/jpeg","image/png","image/webp"].includes(blob.type)){setCurrent({id:photo,unavailable:true});return;}
    temporary=URL.createObjectURL(blob);setCurrent({id:photo,url:temporary});
   },()=>{if(active)setCurrent({id:photo,unavailable:true})});
  };
  const frame=container.current;
  const observer=typeof IntersectionObserver!=="undefined"&&frame?new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){load();observer?.disconnect();}},{rootMargin:"100px"}):undefined;
  if(observer&&frame)observer.observe(frame);else load();
  return()=>{active=false;observer?.disconnect();if(temporary)URL.revokeObjectURL(temporary)};
 },[photo]);
 if(!photo)return null;
 const preview=current?.id===photo?current:null;
 return <div ref={container} className="overflow-hidden rounded-lg bg-[#edf3eb]">
  {preview?.url?
  // eslint-disable-next-line @next/next/no-img-element
  <img src={preview.url} alt={"Photograph of "+item.title} className="aspect-[16/9] w-full object-cover"/>
  :<p className="p-3 text-xs text-[#49624d]">{preview?.unavailable?"Listing photograph unavailable.":"Loading listing photograph…"}</p>}
 </div>;
}

function ListingPhoto({item,owner,onDone}:{item:Listing;owner:boolean;onDone:()=>void}){
 const [error,setError]=useState("");
 const path="/trade/listings/"+item.id;
 const editable=owner&&n(item.offered)>n(item.completed)&&["draft","active","paused"].includes(item.status);
 return <div className="grid gap-2">
 <ListingImage item={item}/>
 {item.photo_id&&<button type="button" className={secondary} onClick={async()=>{setError("");try{await liveDownload("/files/"+item.photo_id+"/download","listing-photo")}catch(e){setError(e instanceof Error?e.message:"Photo unavailable.")}}}><ImageIcon size={16} className="mr-2" aria-hidden/>Download listing photo</button>}
 <Notice error={error}/>
 {editable&&<details><summary className="cursor-pointer text-sm font-semibold">{item.photo_id?"Replace listing photo":"Add a listing photo"}</summary><div className="mt-2"><Action label="Upload photo" run={async d=>{
  const photo=d.get("photo");if(!(photo instanceof File)||!photo.size)throw Error("Choose a JPEG, PNG, or WebP photograph.");
  const uploaded=await liveUpload<{id:string}>(photo,"trade_listing",item.id);
  await live(path,{method:"PATCH",data:{title:item.title,category:item.category,location:item.location,condition:item.condition,description:item.description??null,quantity:n(item.offered)-n(item.completed),asking_price:item.asking_price??null,photo_id:uploaded.id}});
 }} onDone={onDone}><Field label="Listing photo"><input className={input} name="photo" type="file" accept="image/jpeg,image/png,image/webp" required/></Field></Action></div></details>}
 </div>;
}

function ListingView({item,actor,market,onEdit,refresh}:{item:Listing;actor:LiveActor;market:boolean;onEdit:()=>void;refresh:()=>void}){
 const owner=item.owner_id===actor.id,moderates=canReview(actor)&&!owner;
 const canAsk=item.status==="active"&&n(item.available)>0&&!owner&&(market?actor.role===roles.partner:item.resource==="feed"?actor.role===roles.farmer:actor.role===roles.crop);
 const statusPath="/trade/listings/"+item.id+"/status";
 return <Card title={item.title}><div className="grid gap-3">
   <header className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-[#49624d]">{item.category} · {item.location} · {item.district}</p><Badge value={item.status}/></header>
   <dl className="grid gap-2 rounded-lg bg-[#f2f6f1] p-3 text-sm sm:grid-cols-3"><div><dt>Available</dt><dd className="font-semibold">{item.available} {item.unit}</dd></div><div><dt>Reserved</dt><dd className="font-semibold">{item.reserved} {item.unit}</dd></div><div><dt>Asking price</dt><dd className="font-semibold">{item.asking_price==null?"Negotiable":ngn(item.asking_price)+" / "+item.unit}</dd></div></dl>
   <p className="whitespace-pre-wrap break-words text-sm">{item.condition}</p>{item.description&&<p className="whitespace-pre-wrap break-words text-sm">{item.description}</p>}
   {!market&&<p className="text-xs text-[#49624d]">Listings are not safety certifications. Confirm suitability with an approved adviser where appropriate.</p>}
   <ListingPhoto item={item} owner={owner} onDone={refresh}/>
   {owner&&!["closed","removed"].includes(item.status)&&<div className="flex flex-wrap items-start gap-2">
      <button type="button" className={secondary} onClick={onEdit}>Edit listing</button>
      {["draft","paused"].includes(item.status)&&<Action label="Publish" run={()=>live(statusPath,{method:"POST",data:{status:"active"}})} onDone={refresh}/>}
      {item.status==="active"&&<Action label="Pause" quiet run={()=>live(statusPath,{method:"POST",data:{status:"paused"}})} onDone={refresh}/>}
      <Action label="Close listing" quiet confirmMessage="Close this listing? Existing reservations must be resolved first." run={()=>live(statusPath,{method:"POST",data:{status:"closed"}})} onDone={refresh}/>
   </div>}
   {moderates&&!["closed","removed"].includes(item.status)&&<details><summary className="cursor-pointer text-sm font-semibold">Remove listing</summary><div className="mt-2"><Action label="Remove listing" confirmMessage="Remove this listing and cancel its open engagements?" run={d=>live(statusPath,{method:"POST",data:{status:"removed",reason:read(d,"reason")}})} onDone={refresh}><Field label="Moderation reason"><textarea className={input} name="reason" maxLength={1200} rows={2} required/></Field></Action></div></details>}
   {canAsk&&<Action label={market?"Express interest":"Request exchange"} run={d=>live("/trade/listings/"+item.id+"/engagements",{method:"POST",data:{quantity:read(d,"quantity"),message:optional(d,"message")}})} onDone={refresh}><div className={grid}><Field label={"Requested quantity ("+item.unit+")"}><input className={input} name="quantity" type="number" min={market?1:.01} step={market?1:.01} max={n(item.available)} required/></Field><Field label="Message (optional)"><input className={input} name="message" maxLength={1200}/></Field></div></Action>}
   {canAsk&&<ReportForm listing={item.id}/>}
 </div></Card>;
}

function EngagementCard({actor,e,listing,market,refresh}:{actor:LiveActor;e:Engagement;listing?:Listing;market:boolean;refresh:()=>void}){
 const owner=listing?.owner_id===actor.id,requester=e.requester_id===actor.id;
 const canRecord=actor.role===roles.farmer&&!e.record_id&&e.status==="completed"&&(requester&&listing?.resource==="feed"||owner&&listing?.resource==="manure");
 const farms=useData<Farm[]>(canRecord?"/farms":null);
 const update="/trade/engagements/"+e.id+"/status";
 const [conversation,setConversation]=useState("");
 return <article id={"request-"+e.id} className="grid gap-3 rounded-xl bg-[#f3f6f1] p-4">
  <header className="flex flex-wrap justify-between gap-2"><div><h3 className="font-semibold">{e.listing_title??listing?.title??"Exchange engagement"}</h3><p className="text-sm text-[#49624d]">{day(e.created_at)} · Requested {e.quantity} {listing?.unit}</p></div><Badge value={e.status}/></header>
  {e.message&&<p className="break-words text-sm">{e.message}</p>}
  {e.terms&&<p className="break-words text-sm">Agreed terms: {e.terms}</p>}
  {e.completed_quantity!=null&&<p className="text-sm">Completed: {e.completed_quantity} {listing?.unit}{e.amount!=null?" · Recorded total "+ngn(e.amount):""}</p>}
  {owner&&e.status==="requested"&&<details><summary className="cursor-pointer text-sm font-semibold">Review request</summary><div className="mt-2 flex flex-wrap items-start gap-2">
    <Action label="Accept and reserve" run={d=>live(update,{method:"POST",data:{status:"accepted",terms:optional(d,"terms")}})} onDone={refresh}><Field label="Agreed terms (optional)"><input className={input} name="terms" maxLength={1000}/></Field></Action>
    <Action label="Decline" quiet run={()=>live(update,{method:"POST",data:{status:"declined"}})} onDone={refresh}/>
  </div></details>}
  {owner&&e.status==="accepted"&&<details><summary className="cursor-pointer text-sm font-semibold">{market?"Record completed sale":"Record completed exchange"}</summary><div className="mt-2"><Action label="Confirm completion" run={d=>live(update,{method:"POST",data:{status:"completed",quantity:read(d,"quantity"),amount:optional(d,"amount"),paid:optional(d,"paid")}})} onDone={refresh}><div className={grid}>
   <Field label="Actual completed quantity"><input className={input} name="quantity" type="number" min={market?1:.01} step={market?1:.01} max={n(e.quantity)} defaultValue={e.quantity} required/></Field>
   <Field label="Agreed total (₦, optional)"><input className={input} name="amount" type="number" min="0" step=".01"/></Field>
   <Field label="Amount already received (₦, optional)"><input className={input} name="paid" type="number" min="0" step=".01"/></Field>
   </div></Action></div></details>}
  {(owner||requester)&&["requested","accepted"].includes(e.status)&&<Action quiet label="Cancel request" confirmMessage="Cancel this request and release any reservation?" run={()=>live(update,{method:"POST",data:{status:"cancelled"}})} onDone={refresh}/>}
  {(owner||requester)&&<div className="grid gap-2"><Action quiet label="Find conversation" run={async()=>{const thread=await live<{id:string}>("/conversations",{method:"POST",data:{context_type:"trade_engagement",context_id:e.id}});setConversation(thread.id);}}/>{conversation&&<Link href={inApp("/workspace/messages","thread",conversation)} className={secondary}>Open messages <ArrowRight size={16} className="ml-1" aria-hidden/></Link>}<ReportForm listing={e.listing_id} engagement={e.id}/></div>}
  {canRecord&&<details><summary className="cursor-pointer text-sm font-semibold">Link to farm records</summary><div className="mt-2"><Notice {...farms}/><Action label="Record on farm" run={d=>live("/trade/engagements/"+e.id+"/record",{method:"POST",data:{farm_id:read(d,"farm_id"),feed_name:optional(d,"feed_name")}})} onDone={refresh}><Select label="Farm" name="farm_id" options={(farms.data??[]).filter(f=>f.owner_id===actor.id&&f.active&&f.farm_type==="livestock").map(f=>({value:f.id,label:f.name}))} required/>{listing?.resource==="feed"&&<Field label="Feed stock name (optional)"><input className={input} name="feed_name" maxLength={120}/></Field>}</Action></div></details>}
  {e.record_id&&<p className="text-sm font-semibold text-[#28543c]">Recorded on farm ledger.</p>}
 </article>;
}

function Trading({actor,market}:{actor:LiveActor;market:boolean}){
 const ownerCanList=market?actor.role===roles.farmer:actor.role===roles.farmer||actor.role===roles.crop;
 const [view,setView]=useState<View>(market&&actor.role===roles.farmer?"mine":"discover"),[version,bump]=useState(0),[offset,setOffset]=useState(0),[q,setQ]=useState(""),[district,setDistrict]=useState(""),[category,setCategory]=useState(""),[status,setStatus]=useState(""),[maxPrice,setMaxPrice]=useState(""),[selected,setSelected]=useState(""),[request,setRequest]=useState(""),[editing,setEditing]=useState<"new"|"edit"|null>(null);
 useEffect(()=>{const p=new URLSearchParams(window.location.search);const r=p.get("request"),l=p.get("listing");if(r){setRequest(r);setView("engagements");}else if(l){setSelected(l);}},[]);
 const resource=market?"livestock":view==="discover"&&!canReview(actor)?actor.role===roles.crop?"manure":"feed":undefined;
 const listings=useData<Page<Listing>>(view==="engagements"?null:"/trade/listings?"+query({resource,q,district,category,status,max_price:maxPrice,mine:view==="mine",offset}),version);
 const detail=useData<Listing>(selected?"/trade/listings/"+selected:null,version);
 const engagements=useData<Page<Engagement>>(view==="engagements"?"/trade/engagements?"+query({offset,status}):null,version);
 const rows=listings.data?.items??[];
 const shownRows=market?rows:rows.filter(i=>i.resource!=="livestock");
 const directEngagement=useData<Page<Engagement>>(view==="engagements"&&request?"/trade/engagements?"+query({engagement_id:request}):null,version);
 const e=directEngagement.data?.items[0]??engagements.data?.items?.find(i=>i.id===request);
 const requestListing=useData<Listing>(e?"/trade/listings/"+e.listing_id:null,version);
 const refresh=()=>bump(v=>v+1);
 function switchTo(next:View){setView(next);setOffset(0);setStatus("");setSelected("");setEditing(null);setRequest("");}
 return <div className="grid gap-4">
 <section className={box}>
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#49624d]"><Store size={15} aria-hidden/>{market?"Authorized institutional market":"Agricultural exchange"}</p><h2 className="mt-1 text-lg font-semibold">{market?"Livestock availability":"Find and exchange agricultural resources"}</h2></div>{ownerCanList&&<button type="button" className={primary} onClick={()=>{switchTo("mine");setEditing("new");}}>Create listing</button>}</div>
  <nav aria-label="Trade views" className="mt-4 flex flex-wrap gap-2">{(["discover","mine","engagements"] as View[]).filter(v=>v!=="mine"||ownerCanList).filter(v=>v!=="discover"||!(market&&actor.role===roles.farmer)).map(v=><button type="button" key={v} aria-pressed={view===v} className={view===v?primary:secondary} onClick={()=>switchTo(v)}>{v==="discover"?"Discover":v==="mine"?"My listings":"Requests and outcomes"}</button>)}</nav>
 </section>
 {editing&&<><button type="button" className={secondary} onClick={()=>setEditing(null)}>Back to listings</button><ListingForm actor={actor} market={market} existing={editing==="edit"?detail.data:undefined} key={editing+selected} onDone={id=>{setEditing(null);setSelected(id);refresh();}}/></>}
 {!editing&&selected&&<><button type="button" className={secondary} onClick={()=>setSelected("")}>Back to results</button><Notice {...detail}/>{detail.data&&<ListingView item={detail.data} actor={actor} market={detail.data.resource==="livestock"} onEdit={()=>setEditing("edit")} refresh={refresh}/>}</>}
 {!editing&&!selected&&view!=="engagements"&&<Card title={view==="mine"?"Your listings":"Available listings"}>
   <div className={grid}><Field label="Search titles or category"><span className="relative block"><Search className="absolute left-3 top-3" size={16} aria-hidden/><input className={input+" pl-9"} type="search" maxLength={100} value={q} onChange={ev=>{setQ(ev.currentTarget.value);setOffset(0);}}/></span></Field><Select label="District" value={district} onValueChange={s=>{setDistrict(s);setOffset(0);}} options={[{value:"",label:"All districts"},...options(places)]}/><Field label="Exact category (optional)"><input className={input} value={category} maxLength={100} onChange={ev=>{setCategory(ev.currentTarget.value);setOffset(0);}}/></Field><Field label="Maximum asking price (₦)"><input className={input} value={maxPrice} type="number" min="0" step=".01" onChange={ev=>{setMaxPrice(ev.currentTarget.value);setOffset(0);}}/></Field>{(view==="mine"||canReview(actor))&&<Select label="Listing status" value={status} onValueChange={s=>{setStatus(s);setOffset(0);}} options={[{value:"",label:"Any status"},...options(["draft","active","paused","closed","removed"])]}/>}</div>
   <div className="mt-4"><Notice {...listings} empty={listings.data&&!shownRows.length?"No listings match these filters on this page.":undefined}/></div>
   <div className="grid gap-3 sm:grid-cols-2">{shownRows.map(item=><article className="grid gap-2 rounded-xl bg-[#f3f6f1] p-4" key={item.id}><header className="flex flex-wrap items-start justify-between gap-2"><div><Box size={18} className="mb-1 text-[#28543c]" aria-hidden/><h3 className="font-semibold">{item.title}</h3></div><Badge value={item.status}/></header><ListingImage item={item}/><p className="text-sm text-[#49624d]">{item.district} · {item.available} {item.unit} available</p><p className="text-sm font-semibold">{item.asking_price==null?"Negotiable":ngn(item.asking_price)+" / "+item.unit}</p><button type="button" className={secondary} onClick={()=>setSelected(item.id)}>View listing <ArrowRight className="ml-1" size={15} aria-hidden/></button></article>)}</div>
   <Pager offset={offset} length={rows.length} change={setOffset}/>
 </Card>}
 {!editing&&!selected&&view==="engagements"&&<Card title="Requests and outcomes" description="Browse your engagements and associated exchange history. Authorized officers can view their assigned jurisdiction.">
  <Select label="Request status" value={status} onValueChange={s=>{setStatus(s);setOffset(0);setRequest("");}} options={[{value:"",label:"Any status"},...options(["requested","accepted","declined","cancelled","completed"])]}/>
  <div className="mt-3"><Notice {...engagements} empty={engagements.data?.items.length===0?"No engagements were returned.":undefined}/></div>
  <div className="grid gap-2">{(engagements.data?.items??[]).map(i=><button type="button" key={i.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-[#f3f6f1] px-3 py-2 text-left hover:bg-[#dceade] aria-pressed:bg-[#cce6d3]" aria-pressed={request===i.id} onClick={()=>setRequest(i.id)}><span className="text-sm font-semibold">{i.listing_title??"Trade engagement"} · {day(i.created_at)}</span><Badge value={i.status}/></button>)}</div>
  <Pager offset={offset} length={engagements.data?.items.length??0} change={setOffset}/>
  {request&&<div className="mt-4"><Notice error={directEngagement.error??requestListing.error} loading={directEngagement.loading||requestListing.loading} empty={directEngagement.data&&!e?"This request isn’t available to your account.":undefined}/>{e&&<EngagementCard key={e.id} actor={actor} e={e} listing={requestListing.data} market={requestListing.data?requestListing.data.resource==="livestock":market} refresh={refresh}/>}</div>}
 </Card>}
 </div>;
}

export function TradeLive({actor,section}:{actor:LiveActor;section:string}){
 if(section==="organizations")return <OrganizationsLive actor={actor}/>;
 if(section==="complaints")return <ComplaintsLive actor={actor}/>;
 if(section==="access"||section==="staff")return <AccessLive actor={actor}/>;
 if(!isParticipant(actor)&&!canReview(actor))return <Card title="Trade access"><Notice empty="Your account has no authorized trade workspace."/></Card>;
 return <Trading key={section} actor={actor} market={section==="market"}/>;
}
