"use client";

import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { useParams,useRouter } from "next/navigation";
import { ArrowRight, Bell, BookOpen, CircleHelp, ClipboardList, DoorOpen, House, MapPin, Menu, MessageSquare, ShieldCheck, Stethoscope, Store, Tractor, UserRound, Wallet, X, type LucideIcon } from "lucide-react";
import { LpresBrand } from "@/components/brand/lpres-brand";
import { getIlmsSession,signOutIlms,type IlmsSession } from "@/lib/ilms-auth";
import { workspaceService,type WorkspaceSnapshot } from "@/lib/ilms/workspace-service";
import { roles,type Input,type Role } from "@/lib/ilms/domain";
import { AccessPanel } from "@/components/ilms/access-panel";
import { AdvisoryPanel,Empty,ExtensionPanel,HealthPanel,FieldActivityPanel,VeterinaryDirectoryPanel,overviewRows,Panel } from "@/components/ilms/operations-panel";
import { LivestockPanel } from "@/components/ilms/livestock";
import { ProfilePanel } from "@/components/ilms/account/profile-panel";
import { PreferencePanel } from "@/components/ilms/account/preference-panel";
import { SecurityPanel } from "@/components/ilms/account/security-panel";
import { AlertCenter,ConversationCenter } from "@/components/ilms/communication-center";
import { StaffPanel } from "@/components/ilms/staff-panel";
import { InstitutionReport } from "@/components/ilms/institution-report";
import { CustodyPanel } from "@/components/ilms/custody-panel";
import { ExchangePanel } from "@/components/ilms/exchange";
import { TrackingWorkspace } from "@/components/ilms/tracking/tracking-workspace";
import { LiveWorkspace } from "@/components/ilms/live/workspace";
import { ilmsLiveEnabled } from "@/lib/ilms-live-client";
import "./workspace.css";

type Section="overview"|"livestock"|"records"|"finance"|"reports"|"institutional-reports"|"health"|"advisories"|"exchange"|"market"|"tracking"|"support"|"messages"|"notifications"|"access"|"field-activity"|"vet-directory"|"registry"|"organizations"|"complaints"|"account";
const modules:Record<Section,{label:string;icon:LucideIcon;summary:string}>={
 overview:{label:"Overview",icon:House,summary:"Your activity and next steps."},
 livestock:{label:"Livestock",icon:Tractor,summary:"Register and manage your animals and groups."},
 records:{label:"Farm records",icon:ClipboardList,summary:"Log activities and review your record history."},
 finance:{label:"Finances",icon:Wallet,summary:"Track farm income, expenses and outstanding balances."},
 reports:{label:"Reports",icon:BookOpen,summary:"Review and export records you are authorized to use."},
 "institutional-reports":{label:"Reports",icon:BookOpen,summary:"Review and export scoped operational indicators."},
 health:{label:"Animal health",icon:Stethoscope,summary:"Report concerns and follow up on livestock health."},
 advisories:{label:"Advisories",icon:BookOpen,summary:"Review important updates for your area."},
 exchange:{label:"Resource exchange",icon:Store,summary:"Find feed resources and share processed manure."},
 market:{label:"Available livestock",icon:Store,summary:"Manage availability and authorized institutional enquiries."},
 tracking:{label:"Tracking and security",icon:MapPin,summary:"See recorded locations and manage livestock security incidents."},
 support:{label:"Extension support",icon:CircleHelp,summary:"Get assistance, coordinate visits and follow up on requests."},
 messages:{label:"Messages",icon:MessageSquare,summary:"Communicate with contacts linked to your work."},
 notifications:{label:"Notifications",icon:Bell,summary:"Stay up to date on important activity."},
 "field-activity":{label:"Field activity",icon:ClipboardList,summary:"Manage onboarding assistance, visits and follow-up tasks."},
 "vet-directory":{label:"Veterinary directory",icon:Stethoscope,summary:"Find approved veterinary contacts or review credentials in your area."},
 registry:{label:"Livestock registry",icon:Tractor,summary:"Review livestock in your assigned jurisdiction."},
 organizations:{label:"Market organizations",icon:Store,summary:"Review organizations and manage representative access."},
 complaints:{label:"Listings and complaints",icon:ShieldCheck,summary:"Report a listing or request, or review cases assigned to your team."},
 account:{label:"Your account",icon:UserRound,summary:"Manage your profile and preferences without leaving your workspace."},
 access:{label:"Access management",icon:ShieldCheck,summary:"Manage authorized accounts and review the audit history."},
};
const permitted:Record<Role,Section[]>={
 farmer:["overview","livestock","records","health","tracking","exchange","market","finance","reports","support","vet-directory","advisories","complaints","messages","notifications"],
 crop:["exchange","support","advisories","complaints","messages","notifications"],
 partner:["market","complaints","messages","notifications"],
 extension:["overview","support","field-activity","health","vet-directory","tracking","messages","notifications"],
 health:["overview","health","vet-directory","registry","advisories","messages","notifications"],
 supervisor:["overview","registry","health","vet-directory","advisories","support","field-activity","exchange","market","complaints","institutional-reports","access","messages","notifications"],
 value:["overview","exchange","market","complaints","messages","notifications"],
 coordinator:["overview","support","registry","field-activity","messages","notifications"],
 security:["overview","tracking","messages","notifications"],
 admin:["overview","access","organizations","notifications"],
};
const href=(s:Section)=>s==="overview"?"/workspace":"/workspace/"+s;
const mobileShortcuts:Record<Role,Section[]>={
 farmer:["overview","livestock","records","exchange"],
 crop:["exchange","messages"],
 partner:["market","messages","complaints"],
 extension:["overview","support","field-activity","messages"],
 health:["overview","health","advisories","messages"],
 supervisor:["overview","registry","health","institutional-reports"],
 value:["overview","exchange","market","complaints"],
 coordinator:["overview","support","field-activity","registry"],
 security:["overview","tracking","messages"],
 admin:["overview","access","organizations"],
};
const shortLabel:Partial<Record<Section,string>>={overview:"Home",records:"Records",exchange:"Exchange",market:"Market",support:"Support","field-activity":"Field work","institutional-reports":"Reports",tracking:"Tracking",registry:"Registry",organizations:"Partners",complaints:"Complaints",access:"Access",health:"Health"};

export default function WorkspacePage(){
 return ilmsLiveEnabled?<LiveWorkspace/>:<ReviewWorkspace/>;
}

function ReviewWorkspace(){
 const router=useRouter(),{section:parts}=useParams<{section?:string[]}>();
 const [session,setSession]=useState<IlmsSession|null>(null);
 const [snapshot,setSnapshot]=useState<WorkspaceSnapshot|null>(null);
 const [error,setError]=useState("");
 const [status,setStatus]=useState("");
 const [menu,setMenu]=useState(false);
 const pending=useRef(false);
 const content=useRef<HTMLElement>(null);
 const drawer=useRef<HTMLElement>(null);
 const closeButton=useRef<HTMLButtonElement>(null);
 const returnFocus=useRef<HTMLElement|null>(null);
 const toggleDrawer=(trigger:HTMLElement)=>{if(!menu)returnFocus.current=trigger;setMenu(!menu)};
 const refresh=useCallback(async()=>{
  const s=getIlmsSession();
  if(!s){router.replace("/login");return}
  if(!s.onboardingComplete){router.replace("/onboarding");return}
  setSession(s);
  try{setSnapshot(await workspaceService.get());setError("");}catch(err){setSnapshot(null);setError((err as Error).message)}
 },[router]);
 useEffect(()=>{void refresh();const sync=(e:StorageEvent)=>{if(e.key==="lpres.ilms.workspace.v1"||e.key==="lpres.ilms.accounts.v1")void refresh()};window.addEventListener("storage",sync);return()=>window.removeEventListener("storage",sync)},[refresh]);
 useEffect(()=>{if(!window.location.hash)content.current?.scrollTo({top:0});else requestAnimationFrame(()=>{const id=window.location.hash.slice(1);document.getElementById(id)?.scrollIntoView({block:"start"});});},[parts?.join("/")]);
 useEffect(()=>{
  if(!menu)return;
  const mobile=window.matchMedia("(max-width:720px)");
  const collapse=()=>{if(!mobile.matches)setMenu(false)};
  const frame=requestAnimationFrame(()=>closeButton.current?.focus());
  const handle=(e:KeyboardEvent)=>{
    if(e.key==="Escape"){e.preventDefault();setMenu(false);return;}
    if(e.key!=="Tab")return;
    const controls=drawer.current?.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),nav[tabindex]");
    if(!controls?.length)return;
    const first=controls[0], last=controls[controls.length-1];
    if(e.shiftKey&&(document.activeElement===first||!drawer.current?.contains(document.activeElement))){e.preventDefault();last.focus()}
    else if(!e.shiftKey&&(document.activeElement===last||!drawer.current?.contains(document.activeElement))){e.preventDefault();first.focus()}
  };
  mobile.addEventListener("change",collapse);
  window.addEventListener("keydown",handle);
  return()=>{cancelAnimationFrame(frame);mobile.removeEventListener("change",collapse);window.removeEventListener("keydown",handle);if(mobile.matches){returnFocus.current?.focus({preventScroll:true});}};
 },[menu]);
 const run=async(action:string,input:Input)=>{
   if(pending.current)return false;pending.current=true;setStatus("");setError("");
   try{setSnapshot(await workspaceService.perform(action,input));setStatus("Saved.");return true;}catch(err){setError((err as Error).message);return false;}finally{pending.current=false;}
 };
 if(!snapshot||!session)return <main className="ilms-opening"><LpresBrand/>{error?<><p role="alert">{error}</p><button type="button" className="ilms-secondary" onClick={()=>{signOutIlms();router.replace("/login")}}>Return to sign in</button></>:<p role="status">Opening your workspace…</p>}</main>;
 const {data,ops,custody,conversations,staff,marketAvailable}=snapshot,role=data.user.role,items=permitted[role];
 const exchangeTab=parts?.length===2&&parts[0]==="exchange"&&(parts[1]==="listings"||parts[1]==="requests")?parts[1]:undefined;
 const accountTab=parts?.length===2&&parts[0]==="account"&&(parts[1]==="settings"||parts[1]==="security")?parts[1]:undefined;
 const slug=accountTab?"account":exchangeTab?"exchange":parts?.length===1?parts[0] as Section:parts?.length?"unknown":items[0];
 const current=slug==="account"?"account":items.includes(slug as Section)?slug as Section:null;
 const currentMeta=current==="account"&&accountTab==="settings"?{label:"Notification preferences",summary:"Choose which updates appear in your notification centre."}
  :current==="account"&&accountTab==="security"?{label:"Account security",summary:"Manage your password and sign-in sessions."}:current?modules[current]:null;
 const unread=data.notifications.filter(n=>!n.read).length;
 const nav=items.filter(s=>s!=="notifications");
 const rows=overviewRows(data,ops);
 const name=session.fullName.split(" ")[0];
 const shortcuts=role==="crop"?[
  {key:"browse",url:href("exchange"),label:"Exchange",icon:Store,active:current==="exchange"&&!exchangeTab},
  {key:"listings",url:"/workspace/exchange/listings",label:"Listings",icon:ClipboardList,active:current==="exchange"&&exchangeTab==="listings"},
  {key:"requests",url:"/workspace/exchange/requests",label:"Requests",icon:BookOpen,active:current==="exchange"&&exchangeTab==="requests"},
  {key:"messages",url:href("messages"),label:"Messages",icon:MessageSquare,active:current==="messages"},
 ]:mobileShortcuts[role].map(s=>({key:s,url:href(s),label:shortLabel[s]??modules[s].label,icon:modules[s].icon,active:current===s}));
 return <div className={menu?"ilms-workspace ilms-drawer-open":"ilms-workspace"}>
 <a className="ilms-skip" href="#workspace-content">Skip to content</a>
 <header className="ilms-top">
  <div className="ilms-top-identity"><Link href="/workspace" aria-label="ILMS workspace" onClick={()=>setMenu(false)}><LpresBrand size={36}/></Link><span className="ilms-top-divider" aria-hidden/><span className="ilms-top-current">{currentMeta?.label??"Workspace"}</span></div>
  <div className="ilms-top-actions"><Link href={href("notifications")} aria-label={unread?"Notifications, "+unread+" unread":"Notifications"} className="ilms-icon" onClick={()=>setMenu(false)}><Bell size={20} aria-hidden/>{unread>0&&<i/>}</Link><Link href="/workspace/account" aria-label="Your account" aria-current={current==="account"?"page":undefined} className="ilms-account" onClick={()=>setMenu(false)}><UserRound size={17} aria-hidden/><span>{name}</span></Link></div>
 </header>
 <div className="ilms-grid">
 <button type="button" tabIndex={-1} aria-hidden="true" className="ilms-nav-backdrop" onClick={()=>setMenu(false)}/>
 <aside ref={drawer} id="workspace-drawer" className={menu?"ilms-side show":"ilms-side"} aria-label="Workspace menu" role={menu?"dialog":undefined} aria-modal={menu||undefined}>
  <div className="ilms-drawer-heading"><div><small>YOUR WORKSPACE</small><strong>{roles[role]}</strong></div><button ref={closeButton} type="button" aria-label="Close workspace menu" className="ilms-icon" onClick={()=>setMenu(false)}><X size={21} aria-hidden/></button></div>
  <div className="ilms-role"><small>YOUR WORKSPACE</small><strong>{roles[role]}</strong></div>
  <nav id="workspace-nav" aria-label="Workspace navigation" tabIndex={0}>{nav.map(s=>{const Icon=modules[s].icon;return <Link key={s} href={href(s)} aria-current={current===s?"page":undefined} onClick={()=>{setMenu(false);setError("");setStatus("")}}><Icon size={18} aria-hidden/>{modules[s].label}</Link>})}</nav>
  <button type="button" className="ilms-signout" onClick={()=>{signOutIlms();router.replace("/login")}}><DoorOpen size={18} aria-hidden/> Sign out</button>
 </aside>
 <main ref={content} tabIndex={-1} id="workspace-content" className="ilms-content"><div className="ilms-content-inner">
  <header className="ilms-title"><p>{data.user.farm||session.organization||roles[role]}{data.user.area!=="Unassigned"&&" · "+data.user.area}</p><h1>{current==="overview"&&role==="farmer"?"Welcome, "+name:currentMeta?.label??"Page unavailable"}</h1><p>{currentMeta?.summary??"This section is not available for your account."}</p></header>
  {error&&<p role="alert" className="ilms-feedback error">{error}</p>}{status&&<p role="status" className="ilms-feedback">{status}</p>}
  {!current&&<Link className="ilms-primary" href="/workspace">Return to your workspace</Link>}
  {current==="overview"&&<div className="ilms-stack">
   <div className="ilms-metrics">{rows.map(x=><Link href={href(x.href as Section)} key={x.title}><x.icon size={20} aria-hidden/><strong>{x.count}</strong><span>{x.title}</span><ArrowRight size={16} aria-hidden/></Link>)}</div>
   {role==="farmer"&&<Panel title="Quick actions"><div className="ilms-actions"><Link href="/workspace/records">Add a farm record</Link><Link href="/workspace/livestock">Register livestock</Link><Link href="/workspace/health">Report illness</Link><Link href="/workspace/tracking">View tracking</Link></div></Panel>}
   <Panel title="Needs your attention">{data.notifications.filter(n=>!n.read).length===0?<Empty>No unread notifications.</Empty>:<div className="ilms-list">{data.notifications.filter(n=>!n.read).slice(0,4).map(n=><Link className="ilms-entry" key={n.id} href="/workspace/notifications">{n.text}</Link>)}</div>}</Panel>
  </div>}
  {(current==="livestock"||current==="records"||current==="finance"||current==="reports")&&<div className="ilms-stack"><LivestockPanel key={current} section={current} data={data} run={run}/>{current==="livestock"&&<CustodyPanel data={data} transfer={custody} run={run}/>}</div>}
  {current==="institutional-reports"&&<InstitutionReport data={data} ops={ops} run={run}/>}
  {current==="health"&&<HealthPanel data={data} ops={ops} run={run}/>}
  {current==="advisories"&&<AdvisoryPanel data={data} ops={ops} run={run}/>}
  {(current==="exchange"||current==="market")&&(marketAvailable?<ExchangePanel key={current+":"+String(exchangeTab)} view={data} mode={current} initialTab={exchangeTab} run={run}/>:<Panel title="Market access is not active"><Empty>Your organization and representative account must be approved before you can use this workspace.</Empty></Panel>)}
  {current==="tracking"&&<TrackingWorkspace data={data} onAction={async(a,i)=>{if(!await run(a,i))throw Error("Could not save this update. Check the workspace message.")}}/>}
  {current==="support"&&<ExtensionPanel data={data} ops={ops} run={run}/>}
  {current==="messages"&&<ConversationCenter data={data} conversations={conversations} run={run}/>}
  {current==="notifications"&&<AlertCenter data={data} run={run}/>}
  {current==="account"&&(accountTab==="settings"?<PreferencePanel key={session.id+":settings"} account={session} onChange={refresh}/>:accountTab==="security"?<SecurityPanel/>:<ProfilePanel key={session.id} account={session} onChange={refresh}/>)}
  {current==="access"&&<AccessPanel data={data} session={session} staff={staff} run={run}/>}
  {current==="field-activity"&&<FieldActivityPanel data={data} ops={ops} run={run}/>}
  {current==="vet-directory"&&<VeterinaryDirectoryPanel data={data} ops={ops} run={run}/>}
  {(current==="registry"||current==="organizations"||current==="complaints")&&<StaffPanel key={current} panel={current} data={data} staff={staff} session={session} run={run}/>}
 </div></main>
 </div><nav className="ilms-bottom" aria-label="Quick navigation" style={{gridTemplateColumns:"repeat("+(shortcuts.length+1)+",minmax(0,1fr))"}}>{shortcuts.map(s=><Link key={s.key} href={s.url} aria-current={s.active?"page":undefined} onClick={()=>{setMenu(false);setStatus("");setError("")}}><s.icon size={19} aria-hidden/><span>{s.label}</span></Link>)}
 <button type="button" aria-expanded={menu} aria-controls="workspace-drawer" onClick={e=>toggleDrawer(e.currentTarget)}>{menu?<X size={19} aria-hidden/>:<Menu size={19} aria-hidden/>}<span>{menu?"Close":"More"}</span></button></nav></div>
}
