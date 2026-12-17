"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Boxes, ClipboardList, Leaf, MapPin, Package, Plus, Search, SlidersHorizontal, Sprout, Store } from "lucide-react";
import "./exchange-mobile.css";
import { Select } from "@/components/ilms/select";
import { ExchangeReport } from "./staff-panel";
import { isReportedMissing } from "./tracking/tracking-domain";
import type { Input, View } from "@/lib/ilms/domain";
import { listingDetails, photoFor, reservedFor, type TradeListing, type TradeRequest } from "@/lib/ilms/exchange-domain";

type Props = {view:View;mode:"exchange"|"market";initialTab?:Tab;run:(action:string,input:Input)=>Promise<unknown>|unknown};
type Tab = "browse" | "listings" | "requests";
const field = "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";
const label = "block text-sm font-medium text-slate-700";
const cta = "inline-flex min-h-10 items-center justify-center rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";
const basic = "inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";
const cash = (price:number) => new Intl.NumberFormat("en-NG",{ maximumFractionDigits:2,style:"currency",currency:"NGN" }).format(price);
const values = (e:FormEvent<HTMLFormElement>):Input => Object.fromEntries(Array.from(new FormData(e.currentTarget), ([key,value])=>[key,String(value)]));

function Field({title,children}:{title:string;children:ReactNode}) {return <label className={label}>{title}{children}</label>;}
function Empty({children}:{children:ReactNode}) {return <p className="rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-600">{children}</p>;}
function ListingImage({listing}:{listing:TradeListing}) {
  const src=photoFor(listing);
  if(!src) return null;
  // Local curated photos and user-selected browser image data need no remote Next optimizer.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" loading="lazy" className="exchange-listing-photo w-full object-cover" />;
}

export function ExchangePanel({view,mode,initialTab,run}:Props) {
  const market = mode === "market";
  const user = view.user;
  const owner = market ? user.role === "farmer" : user.role === "farmer" || user.role === "crop";
  const oversight = user.role === "supervisor" || user.role === "value";
  const roleAllowed = market ? owner || oversight || user.role === "partner" : owner || oversight;
  const [tab,setTab]=useState<Tab>(initialTab??(market && user.role==="farmer" ? "listings" : "browse"));
  const [query,setQuery]=useState("");
  const [category,setCategory]=useState("");
  const [location,setLocation]=useState("");
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [limit,setLimit]=useState("");
  const [availableOnly,setAvailableOnly]=useState(true);
  const [selected,setSelected]=useState("");
  const [editing,setEditing]=useState<TradeListing|"new"|null>(null);
  const [photo,setPhoto]=useState("");
  const [listingCategory,setListingCategory]=useState<"Feed"|"Manure">("Manure");
  const [photoError,setPhotoError]=useState("");
  const [requestSelected,setRequestSelected]=useState("");
  const [complete,setComplete]=useState("");
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const listings=(view.listings as TradeListing[]).filter(x=>market ? x.resource==="Livestock" : x.resource!=="Livestock");
  const requests=(view.exchanges as TradeRequest[]).filter(x=>listings.some(l=>l.id===x.listing));
  const requestView=requests.find(x=>x.id===requestSelected);
  useEffect(()=>{
    const openRequested=()=>{
      const params=new URLSearchParams(window.location.search);
      const id=params.get("request"), listing=params.get("listing");
      if(id){setRequestSelected(id);setTab("requests");setSelected("");setEditing(null);}
      else if(listing){setSelected(listing);setTab("listings");setEditing(null);setRequestSelected("");}
    };
    openRequested();window.addEventListener("popstate",openRequested);
    return ()=>window.removeEventListener("popstate",openRequested);
  },[]);
  useEffect(()=>{
    if(tab==="requests"&&requestView?.id)document.getElementById("request-"+requestView.id)?.scrollIntoView({block:"center"});
  },[tab,requestView?.id]);
  const reportRun=async(action:string,input:Input)=>(await run(action,input))!==false;
  const item=listings.find(x=>x.id===selected);
  const editItem=editing && editing!=="new" ? editing : undefined;
  const editDetails=editItem && listingDetails(editItem);
  const options=Array.from(new Set(listings.map(x=>listingDetails(x).type))).sort();
  const filtered=listings.filter(x=>{
    const d=listingDetails(x);
    const visible=x.available && (oversight || x.owner===user.id || market || (user.role==="crop" ? x.resource==="Manure" : x.resource==="Feed"));
    return visible && (!query || (x.title+" "+d.type+" "+d.description).toLowerCase().includes(query.trim().toLowerCase()))
      && (!category || d.type===category)
      && (!location || d.location.toLowerCase().includes(location.trim().toLowerCase()))
      && (!limit || (d.price!==undefined && d.price<=Number(limit)))
      && (!availableOnly || x.quantity>(x.reserved??reservedFor(requests,x.id)));
  });
  const doRun=async(action:string,input:Input,message:string)=>{
    setError("");setNotice("");setPending(true);
    try { if(await run(action,input)===false) return false;setNotice(message);return true; }
    catch(e){setError(e instanceof Error ? e.message : "The change could not be saved.");return false;}
    finally{setPending(false);}
  };
  const choosePhoto=(f:File|undefined)=>{
    setPhotoError("");setPhoto("");
    if(!f) return;
    if(!["image/jpeg","image/png","image/webp"].includes(f.type)||f.size>1500000){setPhotoError("Choose a JPEG, PNG or WebP file smaller than 1.5 MB.");return;}
    const reader=new FileReader();reader.onload=()=>setPhoto(String(reader.result));reader.onerror=()=>setPhotoError("The selected photo could not be opened.");reader.readAsDataURL(f);
  };
  const showEdit=(x:TradeListing|"new")=>{setEditing(x);setListingCategory(x!=="new"&&x.resource==="Feed" || user.role==="crop" ? "Feed" : "Manure");setPhoto("");setPhotoError("");setSelected("");setTab("listings");};
  const filterCount=Number(!!category)+Number(!!location.trim())+Number(!!limit)+Number(!availableOnly);
  const clearFilters=()=>{setQuery("");setCategory("");setLocation("");setLimit("");setAvailableOnly(true);};
  if(!roleAllowed) return null;
  return <section aria-label={market?"Institutional market":"Agricultural exchange"} className="ilms-exchange min-w-0 space-y-5 text-slate-900">
    <div className="exchange-intro">
      <div className="min-w-0"><p className="exchange-kicker">{market?<Store size={14} aria-hidden/>:<Sprout size={14} aria-hidden/>}{market?"Market linkages":"Farm resources"}</p><h2 className="exchange-heading">{market?"Institutional market":"Agricultural exchange"}</h2>
      <p className="exchange-description">{market?"Connect approved market partners with livestock farmers.":"Find feed and manure, or list what your farm has to spare."}</p></div>
      {owner && <button type="button" className={cta+" exchange-create"} onClick={()=>showEdit("new")}><Plus size={17} aria-hidden/>{market?"Offer livestock":user.role==="crop"?"List feed":"List resource"}</button>}
    </div>
    <nav aria-label="Exchange views" className="exchange-nav">
      {(["browse","listings","requests"] as const).filter(x=>!(x==="listings"&&!owner&&!oversight)&&!(x==="browse"&&market&&user.role==="farmer")).map(x=>{const Icon=x==="browse"?Search:x==="listings"?Boxes:ClipboardList;return <button key={x} type="button" aria-pressed={x===tab} className="exchange-tab" onClick={()=>{setTab(x);setSelected("");setEditing(null);setRequestSelected("");}}><Icon size={16} aria-hidden/><span>{x==="browse"?"Browse":x==="listings"?(oversight?"Manage listings":"My listings"):(oversight?"Request oversight":"Requests")}</span></button>})}
    </nav>
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {editing && <form key={editItem?.id??"new"} className="exchange-form space-y-4" onSubmit={async e=>{
      e.preventDefault();if(photoError)return;
      const v=values(e);v.resource=market?"Livestock":listingCategory;if(editItem)v.id=editItem.id;if(photo)v.photo=photo;
      if(await doRun("trade.save",v,"Listing saved.")){setEditing(null);setPhoto("");}
    }}>
      <h3 className="text-lg font-semibold">{editItem?"Edit listing":"Create listing"}</h3>
      <div className="grid gap-4 md:grid-cols-2">
        <Field title="Listing title"><input className={field} name="title" maxLength={120} defaultValue={editItem?.title} required /></Field>
        {!market&&user.role==="farmer"&&!editItem&&<Select label="Category" value={listingCategory} onValueChange={v=>setListingCategory(v==="Feed"?"Feed":"Manure")} options={[{value:"Feed",label:"Feed"},{value:"Manure",label:"Manure"}]}/>}
        {market?<Select name="animal" label="Livestock or group" defaultValue={editItem?.animal??""} options={view.animals.filter(a=>a.owner===user.id&&a.state==="active"&&!isReportedMissing(view,a.id)).map(a=>({value:a.id,label:a.name+" · "+a.species+" ("+(a.tag?1:a.untagged)+")"}))} required/>:<Field title="Resource type"><input className={field} name="type" defaultValue={editDetails?.type} placeholder={listingCategory==="Feed"?"e.g. Maize stalk residue":"e.g. Composted cattle manure"} required /></Field>}
        <Field title="Remaining offered quantity"><input className={field} name="quantity" type="number" min={market?1:0.01} step={market?1:"any"} defaultValue={editItem?.quantity} required /></Field>
        {!market&&<Select label="Unit" name="unit" defaultValue={editItem?.unit??"kg"} options={["kg","bags","bales","tonnes"].map(v=>({value:v,label:v}))} required/>}
        <Field title="General location (no precise address)"><input className={field} name="location" defaultValue={editDetails?.location??user.area} required /></Field>
        <Field title={"Price per "+(market?"head":"listed unit")+" (₦, leave blank if negotiable)"}><input className={field} name="price" type="number" min="0" step="0.01" defaultValue={editDetails?.price} /></Field>
        <Field title={market?"Grade or condition (optional)":listingCategory==="Feed"?"Condition and storage":"Manure source, processing and condition"}><input className={field} name="condition" defaultValue={editDetails?.condition} required={!market} /></Field>
        {market&&<><Field title="Average weight in kg (optional)"><input className={field} name="weight" type="number" min="0.01" step="any" defaultValue={editDetails?.weight} /></Field>
          <Field title="Available from (optional)"><input className={field} name="readyOn" type="date" defaultValue={editDetails?.readyOn} /></Field></>}
        <Field title="Description (optional)"><textarea className={field} name="description" rows={2} maxLength={500} defaultValue={editDetails?.description} /></Field>
        <Field title="Listing photo (optional)"><input type="file" className={field} accept="image/jpeg,image/png,image/webp" onChange={e=>choosePhoto(e.target.files?.[0])} /></Field>
        {photoError&&<p role="alert" className="text-sm text-red-900">{photoError}</p>}
        {editDetails?.photo&&!photo&&<label className={label}><input name="removePhoto" type="checkbox" value="yes" /> Remove existing photo</label>}
        <Select label="Visibility" name="status" defaultValue={editDetails?.status==="Paused"?"Paused":editDetails?.status==="Active"?"Active":"Draft"} options={[{value:"Draft",label:"Draft (private)"},{value:"Active",label:"Publish"},{value:"Paused",label:"Paused"}]} required/>
      </div>
      {!market&&<p className="text-sm text-slate-600">{listingCategory==="Feed"?"Describe storage and condition accurately. Listings do not certify feed suitability.":"List appropriately processed manure only. Describe how it was processed; listings are not safety certifications."}</p>}
      <div className="exchange-form-actions"><button className={cta} disabled={pending||!!photoError}>Save listing</button><button type="button" className={basic} onClick={()=>setEditing(null)}>Cancel</button></div>
    </form>}
    {tab==="browse"&&!item&&<>
      <div className="exchange-filter-panel">
        <div className="exchange-search-row">
          <label className="exchange-search"><span className="sr-only">Search</span><Search size={18} aria-hidden/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search listings" /></label>
          <button type="button" className="exchange-filter-toggle" aria-controls="ilms-exchange-filters" aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(!filtersOpen)}><SlidersHorizontal size={17} aria-hidden/> Filters{filterCount>0&&<span className="exchange-filter-count">{filterCount}</span>}</button>
        </div>
        <div id="ilms-exchange-filters" className="exchange-filter-fields" data-open={filtersOpen}>
          <Select label="Resource type" value={category} onValueChange={setCategory} options={[{value:"",label:"All types"},...options.map(x=>({value:x,label:x}))]}/>
          <Field title="General location"><input className={field} value={location} onChange={e=>setLocation(e.target.value)} placeholder="e.g. Jos South" /></Field>
          <Field title="Maximum unit price (₦)"><input type="number" min="0" className={field} value={limit} onChange={e=>setLimit(e.target.value)} /></Field>
          <label className="exchange-availability-filter"><input type="checkbox" checked={availableOnly} onChange={e=>setAvailableOnly(e.target.checked)} /> Only unreserved listings</label>
          {filtersOpen&&<button type="button" className={cta+" exchange-filter-done"} onClick={()=>setFiltersOpen(false)}>Done</button>}
        </div>
      </div>
      <div className="exchange-results-label"><p role="status"><strong>{filtered.length}</strong> {filtered.length===1?"listing":"listings"}</p>{(filterCount>0||query)&&<button type="button" onClick={clearFilters}>Clear filters</button>}</div>
      {filtered.length===0?<Empty>No published listings match your filters.</Empty>:<ul className="exchange-cards">{filtered.map(x=>{
        const d=listingDetails(x);const remaining=Math.max(0,x.quantity-(x.reserved??reservedFor(requests,x.id)));
        return <li key={x.id} className="exchange-card"><div className="exchange-card-media">{photoFor(x)?<ListingImage listing={x}/>:<div className="exchange-photo-fallback"><Package size={30} aria-hidden/></div>}<span className="exchange-resource-tag"><Leaf size={13} aria-hidden/>{x.resource}</span></div><div className="exchange-card-body">
          <div><h3 className="exchange-card-title">{x.title}</h3>{d.location&&<p className="exchange-card-location"><MapPin size={14} aria-hidden/>{d.location}</p>}</div>
          <div className="exchange-card-bottom"><div className="min-w-0"><p className="exchange-price">{d.price===undefined?"Price negotiable":cash(d.price)+" / "+x.unit}</p><p className="exchange-stock">{remaining} {x.unit} available</p></div>
          <button type="button" className="exchange-view" onClick={()=>setSelected(x.id)}>View listing <ArrowUpRight size={15} aria-hidden/></button></div>
        </div></li>;
      })}</ul>}
    </>}
    {item&&(()=>{
      const d=listingDetails(item);
      const remaining=Math.max(0,item.quantity-(item.reserved??reservedFor(requests,item.id)));
      const permission = item.available && remaining > 0 && item.owner!==user.id && (market?user.role==="partner":item.resource==="Feed"?user.role==="farmer":user.role==="crop");
      return <article className="exchange-detail"><div className="max-w-xl"><ListingImage listing={item} /></div><div className="exchange-detail-body space-y-3">
        <button type="button" className={basic+" gap-2"} onClick={()=>setSelected("")}><ArrowLeft size={16} aria-hidden/>Back to listings</button><h3 className="text-xl font-semibold">{item.title}</h3>
        <p className="text-sm text-slate-700">{d.type} · {d.location} · {remaining} {item.unit} available · {d.price===undefined?"Negotiable":cash(d.price)+" / "+item.unit}</p>
        <p className="text-sm text-slate-600">Listed by {view.users.find(x=>x.id===item.owner)?.name??"Registered participant"}</p>
        {d.description&&<p className="text-sm">{d.description}</p>}{d.condition&&<p className="text-sm text-slate-600">{d.condition}</p>}{d.weight&&<p className="text-sm">Approximate weight: {d.weight} kg</p>}{d.readyOn&&<p className="text-sm">Available from {d.readyOn}</p>}
        {!market&&<p className="text-sm text-slate-600">Confirm suitability with a qualified adviser where appropriate. Arrange collection and payment directly with the supplier.</p>}
        {permission&&<form className="space-y-3" onSubmit={async e=>{e.preventDefault();if(await doRun("trade.request",{...values(e),id:item.id},"Request sent.")){setSelected("");setTab("requests");}}}>
          <Field title={"Quantity ("+item.unit+")"}><input type="number" name="quantity" min={market?1:0.01} max={remaining} step={market?1:"any"} className={field} required /></Field>
          <Field title="Proposed arrangement (optional)"><input name="terms" className={field} maxLength={500} /></Field>
          <Field title="Message to supplier (optional)"><textarea name="note" className={field} maxLength={500} /></Field>
          <button disabled={pending} className={cta}>{market?"Express interest":"Send request"}</button>
        </form>}
        {item.owner!==user.id&&item.available&&!oversight&&<ExchangeReport listing={item.id} run={reportRun}/>}
      </div></article>;
    })()}
    {tab==="listings"&&!editing&&!item&&<>{listings.filter(x=>oversight||x.owner===user.id).length===0?<Empty>No listings have been created yet.</Empty>:<ul className="divide-y rounded-xl border border-slate-200 bg-white">{listings.filter(x=>oversight||x.owner===user.id).map(x=>{
      const d=listingDetails(x);const terminal=["Closed","Exhausted"].includes(d.status);const reserved=x.reserved??reservedFor(requests,x.id);
      return <li key={x.id} className="exchange-manage-row"><div className="min-w-0">
        <h3 className="font-semibold">{x.title}</h3><p className="text-sm text-slate-600">{d.status} · {x.quantity} {x.unit} remaining · {reserved} reserved · {d.sold} completed</p>
      </div><div className="flex flex-wrap gap-2">
        <button type="button" className={basic} onClick={()=>setSelected(x.id)}>Details</button>
        {!terminal&&x.owner===user.id&&<button type="button" className={basic} onClick={()=>showEdit(x)}>Edit listing</button>}
        {d.status==="Active"&&x.owner===user.id&&<button disabled={pending} type="button" className={basic} onClick={()=>void doRun("trade.status",{id:x.id,status:"Paused"},"Listing paused.")}>Pause</button>}
        {!terminal&&(owner||oversight)&&<button disabled={pending} type="button" className={basic} onClick={()=>void doRun("trade.status",{id:x.id,status:"Closed"},"Listing closed.")}>Close listing</button>}
      </div></li>;
    })}</ul>}</>}
    {tab==="requests"&&<>{requests.length===0?<Empty>No requests yet. Requests and responses appear here.</Empty>:<ul className="space-y-3">{requests.map(q=>{
      const l=listings.find(x=>x.id===q.listing)!;const inbound=q.to===user.id;const outbound=q.from===user.id;const steps=q.detail;
      const record=q.state==="Completed"&&steps&&!steps.recorded&&user.role==="farmer"&&((inbound&&l.resource==="Manure")||(outbound&&l.resource==="Feed"));
      return <li key={q.id} id={"request-"+q.id} className="exchange-request-card space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{l.title}</h3><p className="text-sm text-slate-600">{inbound?"Incoming":outbound?"Sent":"Under oversight"} · {q.quantity} {l.unit} · {q.state}</p></div>
        {(inbound||outbound)&&<button type="button" className={basic} onClick={()=>setRequestSelected(requestSelected===q.id?"":q.id)}>{requestSelected===q.id?"Hide conversation":"View conversation"}</button>}</div>
        {steps?.terms&&<p className="text-sm">Proposal: {steps.terms}</p>}{steps?.note&&<p className="text-sm">Initial message: {steps.note}</p>}{steps?.completed!==undefined&&<p className="text-sm">Completed: {steps.completed} {l.unit}</p>}
        <div className="flex flex-wrap gap-2">
          {inbound&&q.state==="Requested"&&(["Accepted","Declined"] as const).map(state=><button key={state} disabled={pending} type="button" className={state==="Accepted"?cta:basic} onClick={()=>void doRun("trade.requestStatus",{id:q.id,state},"Request updated.")}>{state==="Accepted"?"Accept":"Decline"}</button>)}
          {outbound&&["Requested","Accepted"].includes(q.state)&&<button disabled={pending} type="button" className={basic} onClick={()=>void doRun("trade.requestStatus",{id:q.id,state:"Cancelled"},"Request cancelled.")}>Cancel request</button>}
          {inbound&&q.state==="Accepted"&&<button type="button" className={cta} onClick={()=>setComplete(complete===q.id?"":q.id)}>{market?"Record sale":"Record exchange"}</button>}
        </div>
        {complete===q.id&&q.state==="Accepted"&&inbound&&<form className="space-y-2 rounded-lg bg-slate-50 p-3" onSubmit={async e=>{e.preventDefault();if(await doRun("trade.requestStatus",{...values(e),id:q.id,state:"Completed"},"Completion recorded."))setComplete("");}}>
          <Field title={"Actual quantity ("+l.unit+")"}><input type="number" min={market?1:0.01} step={market?1:"any"} className={field} name="quantity" defaultValue={q.quantity} required /></Field>
          <Field title="Agreed total (₦)"><input type="number" className={field} name="amount" min="0" step="0.01" /></Field>
          {market&&<Field title="Amount received (₦)"><input type="number" className={field} name="paid" min="0" step="0.01" /></Field>}
          <p className="text-sm text-slate-600">{market?"Confirm only after the sale. This updates livestock and farm records.":"This records your exchange outcome, not an electronic payment."}</p>
          <button disabled={pending} className={cta}>Confirm completion</button>
        </form>}
        {record&&<form className="space-y-2 rounded-lg bg-slate-50 p-3" onSubmit={async e=>{e.preventDefault();await doRun("trade.record",{...values(e),id:q.id},"Farm record saved.");}}>
          <h4 className="font-medium">{l.resource==="Feed"?"Add to feed inventory":"Record manure income"}</h4>
          {l.resource==="Feed"&&l.unit.toLowerCase()!=="kg"&&<Field title="Total feed received (kg)"><input type="number" name="kg" className={field} required min="0.01" step="any" /></Field>}
          <Field title={l.resource==="Feed"?"Amount paid (₦)":"Amount received (₦)"}><input type="number" name="amount" className={field} min={l.resource==="Feed"?0:0.01} step="0.01" required /></Field>
          <button disabled={pending} className={basic}>Save linked farm record</button>
        </form>}
        {(inbound||outbound)&&<ExchangeReport listing={q.listing} exchange={q.id} run={reportRun}/>}
        {requestView?.id===q.id&&(inbound||outbound)&&<div className="space-y-2 rounded-lg bg-slate-50 p-3">
          <h4 className="font-medium">Listing conversation</h4>
          <ul className="space-y-2">{view.messages.filter(x=>x.context==="exchange:"+q.id||x.text.startsWith("[Exchange "+q.id+"] ")).sort((a,b)=>a.at.localeCompare(b.at)).map(m=><li key={m.id} className="text-sm"><strong>{m.from===user.id?"You":view.users.find(x=>x.id===m.from)?.name??"Participant"}:</strong> {m.context?m.text:m.text.split("] ").slice(1).join("] ")}</li>)}</ul>
          <form className="space-y-2" onSubmit={async e=>{e.preventDefault();const f=e.currentTarget;if(await doRun("trade.message",{...values(e),id:q.id},"Message sent."))f.reset();}}><Field title="Message"><textarea rows={2} name="detail" maxLength={438} className={field} required /></Field><button disabled={pending} className={cta}>Send message</button></form>
        </div>}
      </li>;
    })}</ul>}</>}
  </section>;
}
