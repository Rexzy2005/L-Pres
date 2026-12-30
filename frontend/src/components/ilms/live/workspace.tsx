"use client";

import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { useParams,useRouter } from "next/navigation";
import { Bell, BookOpen, CircleHelp, ClipboardList, DoorOpen, House, MapPin, Menu, MessageSquare, ShieldCheck, Stethoscope, Store, Tractor, UserRound, Wallet, X, type LucideIcon } from "lucide-react";
import { LpresBrand } from "@/components/brand/lpres-brand";
import { live, LiveError, type LiveActor } from "@/lib/ilms-live-client";
import { toIlmsSession } from "@/lib/ilms-live-auth";
import { ProfilePanel } from "@/components/ilms/account/profile-panel";
import { PreferencePanel } from "@/components/ilms/account/preference-panel";
import { SecurityPanel } from "@/components/ilms/account/security-panel";
import { FarmLive } from "./farm";
import { HealthLive } from "./health";
import { TrackingLive } from "./tracking";
import { TradeLive } from "./trade";
import { CommsLive } from "./comms";
import { OperationalOverview } from "./overview";

import { roleOf, roles, type WorkspaceRole as Role } from "@/lib/ilms-roles";
import { SpecialistReports } from "./specialist-reports";

const farmerActions = [
  {href:"/workspace/records#add-record", label:"Add record", icon:ClipboardList},
  {href:"/workspace/livestock#register", label:"Add animal", icon:Tractor},
  {href:"/workspace/health#report", label:"Report illness", icon:Stethoscope},
  {href:"/workspace/exchange", label:"Find feed", icon:Store},
  {href:"/workspace/tracking", label:"Track animal", icon:MapPin},
];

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
 farmer:["overview","livestock","records","health","tracking","exchange","market","finance","reports","support","field-activity","vet-directory","advisories","complaints","messages","notifications"],
 crop:["overview","exchange","support","field-activity","advisories","complaints","messages","notifications"],
 partner:["overview","market","complaints","messages","notifications"],
 extension:["overview","support","field-activity","health","vet-directory","messages","notifications"],
 health:["overview","health","vet-directory","registry","advisories","institutional-reports","messages","notifications"],
 supervisor:["overview","registry","health","vet-directory","advisories","support","field-activity","exchange","market","complaints","institutional-reports","access","messages","notifications"],
 value:["overview","exchange","market","complaints","institutional-reports","messages","notifications"],
 coordinator:["overview","support","registry","field-activity","institutional-reports","messages","notifications"],
 security:["overview","tracking","messages","notifications"],
 admin:["overview","access","organizations","tracking","notifications"],
};
const mobileShortcuts:Record<Role,Section[]>={
 farmer:["overview","livestock","records","exchange"],
 crop:["overview","exchange","messages"],
 partner:["overview","market","messages"],
 extension:["overview","support","field-activity","messages"],
 health:["overview","health","advisories","messages"],
 supervisor:["overview","registry","health","institutional-reports"],
 value:["overview","exchange","market","complaints"],
 coordinator:["overview","support","field-activity","registry"],
 security:["overview","tracking","messages"],
 admin:["overview","access","tracking"],
};
const shortLabel:Partial<Record<Section,string>>={overview:"Home",records:"Records",exchange:"Exchange",market:"Market",support:"Support","field-activity":"Field work","institutional-reports":"Reports",tracking:"Tracking",registry:"Registry",organizations:"Partners",complaints:"Complaints",access:"Access",health:"Health"};

const sectionPath=(s:Section)=>s==="overview"?"/workspace":"/workspace/"+s;
const healthPages=new Set(["health","advisories","support","field-activity","vet-directory"]);
const farmPages=new Set(["livestock","records","finance","reports","registry","institutional-reports"]);
const tradePages=new Set(["exchange","market","access","organizations","complaints"]);
const commsPages=new Set(["messages","notifications"]);

export function LiveWorkspace(){
  const router=useRouter(),{section:parts}=useParams<{section?:string[]}>();
  const [offline,setOffline]=useState(false);
  const [actor,setActor]=useState<LiveActor|null>(null),[error,setError]=useState(""),[drawer,setDrawer]=useState(false),[unread,setUnread]=useState<number|null>(null);
  const content=useRef<HTMLElement>(null), aside=useRef<HTMLElement>(null), close=useRef<HTMLButtonElement>(null), trigger=useRef<HTMLElement|null>(null);
  const load=useCallback(async()=>{
    try{
      const actor=await live<LiveActor>("/auth/me");
      if(!actor.onboardingComplete){router.replace("/onboarding");return;}
      setActor(actor);setError("");
    }catch(e){
      if(e instanceof LiveError&&e.status===401){router.replace("/login");return;}
      setError(e instanceof Error?e.message:"Couldn’t load your account.");
    }
  },[router]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{
    const check=()=>setOffline(!navigator.onLine);
    check();window.addEventListener("online",check);window.addEventListener("offline",check);
    return ()=>{window.removeEventListener("online",check);window.removeEventListener("offline",check);};
  },[]);
  useEffect(()=>{
    if(!actor?.id)return;
    let current=true;
    const get=()=>void live<{unread_count:number}>("/notifications?limit=1").then(x=>{if(current)setUnread(x.unread_count)}).catch(()=>{if(current)setUnread(null)});
    get();const timer=setInterval(get,30000);
    return()=>{current=false;clearInterval(timer)};
  },[actor?.id,parts?.join("/")]);
  useEffect(()=>{content.current?.scrollTo({top:0});},[parts?.join("/")]);
  useEffect(()=>{
    if(!drawer)return;
    const mobile=window.matchMedia("(max-width:720px)");
    const collapse=()=>{if(!mobile.matches)setDrawer(false)};
    const frame=requestAnimationFrame(()=>close.current?.focus());
    const key=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){setDrawer(false);e.preventDefault();return;}
      if(e.key!=="Tab")return;
      const nodes=aside.current?.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),nav[tabindex]");
      if(!nodes?.length)return;
      const first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    };
    mobile.addEventListener("change",collapse);window.addEventListener("keydown",key);
    return()=>{cancelAnimationFrame(frame);mobile.removeEventListener("change",collapse);window.removeEventListener("keydown",key);
      if(mobile.matches)trigger.current?.focus({preventScroll:true});};
  },[drawer]);
  async function logout(){
    try{await live("/auth/logout",{method:"POST"});router.replace("/login");}
    catch(e){setError(e instanceof Error?e.message:"Couldn’t sign out.");}
  }
  const role=actor&&roleOf(actor);
  if(!actor||!role)return <main className="ilms-opening"><LpresBrand/>{error?<><p role="alert">{error}</p><button className="ilms-secondary" onClick={()=>void load()}>Try again</button></>:actor?<><p role="alert">No workspace has been assigned to this account.</p><button className="ilms-secondary" onClick={()=>void logout()}>Sign out</button></>:<p role="status">Opening your workspace…</p>}</main>;
  const authorized=[...permitted[role]];
  if(actor.permissions.includes("manage-organizations")&&!authorized.includes("organizations"))authorized.push("organizations");
  if((actor.permissions.includes("manage-accounts")||actor.permissions.includes("verify-farmers"))&&!authorized.includes("access"))authorized.push("access");
  const path=parts?.[0]??authorized[0];
  const section=(path==="account"||authorized.includes(path as Section))?path as Section:null;
  const label=section?modules[section].label:"Workspace";
  const first=actor.fullName.split(" ")[0];
  const sub=parts?.[1];
  const nav=[...authorized,"account" as Section];
  const account=toIlmsSession(actor);
  return <div className={drawer?"ilms-workspace ilms-drawer-open":"ilms-workspace"}>
    <a className="ilms-skip" href="#workspace-content">Skip to content</a>
    <header className="ilms-top">
      <div className="ilms-top-identity"><Link href="/workspace" aria-label="ILMS workspace"><LpresBrand size={36}/></Link><span className="ilms-top-divider" aria-hidden/><span className="ilms-top-current">{label}</span></div>
      <div className="ilms-top-actions"><Link href="/workspace/notifications" aria-label={unread?"Notifications, "+unread+" unread":"Notifications"} className="ilms-icon"><Bell size={20} aria-hidden/>{!!unread&&<i/>}</Link><Link href="/workspace/account" aria-label="Your account" className="ilms-account"><UserRound size={17} aria-hidden/><span>{first}</span></Link></div>
    </header>
    <div className="ilms-grid">
      <button type="button" tabIndex={-1} aria-hidden="true" className="ilms-nav-backdrop" onClick={()=>setDrawer(false)}/>
      <aside ref={aside} id="workspace-drawer" className={drawer?"ilms-side show":"ilms-side"} aria-label="Workspace menu" role={drawer?"dialog":undefined} aria-modal={drawer||undefined}>
        <div className="ilms-drawer-heading"><div><small>YOUR WORKSPACE</small><strong>{roles[role]}</strong></div><button ref={close} aria-label="Close workspace menu" type="button" className="ilms-icon" onClick={()=>setDrawer(false)}><X size={20}/></button></div>
        <div className="ilms-role"><small>YOUR WORKSPACE</small><strong>{roles[role]}</strong></div>
        <nav aria-label="Workspace navigation" tabIndex={0}>{nav.map(s=>{const Icon=modules[s].icon;return <Link key={s} href={sectionPath(s)} aria-current={section===s?"page":undefined} onClick={()=>setDrawer(false)}><Icon size={19} aria-hidden/><span>{modules[s].label}</span></Link>;})}</nav>
        <button type="button" className="ilms-signout" onClick={()=>void logout()}><DoorOpen size={18} aria-hidden/> Sign out</button>
      </aside>
      <main ref={content} tabIndex={-1} id="workspace-content" className="ilms-content"><div className="ilms-content-inner">
        <header className={section==="overview"?"ilms-title ilms-title-home":"ilms-title"}><p>{actor.farmName||actor.organization||roles[role]}{actor.lga&&" · "+actor.lga}</p><h1>{section==="overview"?"Welcome, "+first:label}</h1>{section!=="overview"&&<span>{section==="field-activity"&&(role==="farmer"||role==="crop")?"Review scheduled visits, observations and follow-ups recorded for you.":section?modules[section].summary:"This screen isn’t available to your role."}</span>}</header>
        {offline&&<p role="status" className="ilms-warn">You’re offline. Leave this page open to keep your form. Reconnect before saving. Changes are not queued.</p>}
        {error&&<p role="alert" className="ilms-feedback error">{error}</p>}
        {!section&&<Link className="ilms-primary" href="/workspace">Return to your workspace</Link>}
        {section==="overview"&&<OperationalOverview actorId={actor.id} actions={role==="farmer" ? farmerActions :
          authorized.filter(item=>item!=="overview").slice(0,5).map(item=>({href:sectionPath(item),label:modules[item].label,icon:modules[item].icon}))}/>}
        {section==="institutional-reports"&&role!=="supervisor" ? <SpecialistReports actor={actor}/> :
          section&&farmPages.has(section)&&<FarmLive key={section} actor={actor} section={section}/>}
        {section&&healthPages.has(section)&&<HealthLive key={section} actor={{...actor,role}} section={section}/>}
        {section&&tradePages.has(section)&&<TradeLive key={section+":"+(sub||"")} actor={actor} section={section}/>}
        {section==="tracking"&&<TrackingLive actor={actor} section={section}/>}
        {section&&commsPages.has(section)&&<CommsLive key={section} actor={actor} section={section}/>}
        {section==="account"&&(sub==="settings"?<PreferencePanel account={account} onChange={load}/>:sub==="security"?<SecurityPanel/>:<ProfilePanel account={account} onChange={load}/>)}
      </div></main>
    </div>
    <nav className="ilms-bottom" aria-label="Quick navigation" style={{gridTemplateColumns:"repeat("+(mobileShortcuts[role].length+1)+",minmax(0,1fr))"}}>
      {mobileShortcuts[role].map(item=>{const Icon=modules[item].icon;return <Link href={sectionPath(item)} key={item} aria-current={section===item?"page":undefined} onClick={()=>setDrawer(false)}><Icon size={19} aria-hidden/><span>{shortLabel[item]||modules[item].label}</span></Link>;})}
      <button type="button" aria-expanded={drawer} aria-controls="workspace-drawer" onClick={e=>{trigger.current=e.currentTarget;setDrawer(v=>!v);}}>{drawer?<X size={19}/>:<Menu size={19}/>}<span>{drawer?"Close":"More"}</span></button>
    </nav>
  </div>;
}
