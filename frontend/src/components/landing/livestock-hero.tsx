"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight, Bell, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import "./livestock-hero.css";

const slides = [
 { id:"livestock", src:"/images/hero/herd.webp", label:"Livestock management", title:"Know your herd.", accent:"At a glance.", detail:"See your animals and groups in one place.", mobile:"85%" },
 { id:"records", src:"/images/hero/records.webp", label:"Farm records", title:"Keep better", accent:"farm records.", detail:"Log births, sales and daily farm activity.", mobile:"86%" },
 { id:"communication", src:"/images/hero/communication.webp", label:"Farmer support", title:"Ask for help.", accent:"Stay in touch.", detail:"Message your extension officer and follow up in one place.", mobile:"82%" },
 { id:"tracking", src:"/images/hero/collar.webp", label:"Animal tracking", title:"Track your", accent:"livestock.", detail:"See the last location reported by a supported tracker.", mobile:"86%" },
 { id:"reporting", src:"/images/hero/health.webp", label:"Illness reporting", title:"Spot signs of", accent:"illness early.", detail:"Report symptoms you notice in your animals.", mobile:"85%" },
 { id:"outbreak", src:"/images/hero/outbreak.webp", label:"Early Disease Alerts", title:"Outbreak nearby?", accent:"Know what to do.", detail:"See warnings about confirmed outbreaks nearby and precautions for your livestock.", channelNote:"SMS and push delivery planned", mobile:"83%" },
] as const;

const duration = 6400;
const twoDigits = (n:number) => String(n).padStart(2,"0");
const wrap = (n:number) => (n + slides.length) % slides.length;

export function LivestockHero(){
 const hero = useRef<HTMLElement>(null);
 const [active,setActive] = useState(0);
 const [pending,setPending] = useState<number|null>(null);
 const [paused,setPaused] = useState(false);
 const [visible,setVisible] = useState(true);
 const [pageVisible,setPageVisible] = useState(true);
 const [announcement,setAnnouncement] = useState("");
 const [available,setAvailable] = useState<number[]>([0]);
 const [unavailable,setUnavailable] = useState<number[]>([]);

 useEffect(()=>{
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const respectMotion = () => { if(motion.matches)setPaused(true); };
  respectMotion();
  motion.addEventListener("change",respectMotion);
  const check = () => setPageVisible(!document.hidden);
  check();
  document.addEventListener("visibilitychange",check);
  const root = hero.current;
  const observer = typeof IntersectionObserver!=="undefined"
    ?new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.1}):null;
  if(root)observer?.observe(root);
  return ()=>{
   motion.removeEventListener("change",respectMotion);
   document.removeEventListener("visibilitychange",check);
   observer?.disconnect();
  };
 },[]);

 useEffect(()=>{
  if(pending===null)return;
  if(available.includes(pending)){
   setActive(pending);
   setAnnouncement("Slide "+(pending+1)+" of "+slides.length+": "+slides[pending].label);
   setPending(null);
  }else if(unavailable.includes(pending)){
   setAnnouncement("That image could not be loaded.");
   setPending(null);
  }
 },[available,pending,unavailable]);

 useEffect(()=>{
  if(paused||!visible||!pageVisible||available.length<2)return;
  const timer = window.setTimeout(()=>{
   for(let step=1;step<slides.length;step++){
    const next = wrap(active+step);
    if(available.includes(next)){setActive(next);break;}
   }
  },duration);
  return ()=>window.clearTimeout(timer);
 },[active,paused,visible,pageVisible,available]);

 function navigate(direction:number){
  setPaused(true);
  for(let step=1;step<slides.length;step++){
   const next = wrap((pending??active)+direction*step);
   if(!unavailable.includes(next)){setPending(next);break;}
  }
 }

 const story = slides[active];
 return <section ref={hero} className="field-hero" aria-label="L-PRES product highlights" data-slide={active+1} data-story={story.id}>
  <div className="field-hero-media" aria-hidden="true">{slides.map((slide,i)=>
   <div key={slide.id} className="field-hero-frame" data-active={i===active} style={{"--hero-mobile-position":slide.mobile} as CSSProperties}>
    <Image fill priority={i===0} loading={i===0?undefined:"lazy"} unoptimized src={slide.src} alt="" sizes="100vw"
      onLoad={()=>setAvailable(old=>old.includes(i)?old:[...old,i].sort())}
      onError={()=>{setUnavailable(old=>old.includes(i)?old:[...old,i]);setAvailable(old=>old.filter(index=>index!==i));}}/>
   </div>
  )}</div>
  <div className="field-hero-tint" aria-hidden="true"/>
  <div className="field-hero-inner">
   <div className="field-hero-copy">
    <div className="field-hero-story" key={story.id}>
     <p className="field-hero-eyebrow">{story.label}</p>
     <h1 id="landing-title">{story.title}<br/><em>{story.accent}</em></h1>
     <p className="field-hero-description">{story.detail}</p>
     {"channelNote" in story&&<p className="field-hero-channel"><Bell size={14} aria-hidden/>{story.channelNote}</p>}
    </div>
    <div className="field-hero-actions">
     <Link href="/register" className="field-hero-cta">Create a farmer account <ArrowRight size={17} aria-hidden/></Link>
     <Link href="#features" className="field-hero-explore">Explore ILMS <ArrowDown size={16} aria-hidden/></Link>
    </div>
   </div>
   <div className="field-hero-footer">
    <div className="field-hero-index" aria-hidden="true"><strong>{twoDigits(active+1)}<span> / {twoDigits(slides.length)}</span></strong><div className="field-hero-divider"/><span>Plateau State, Nigeria</span></div>
    <div className="field-hero-controls" role="group" aria-label="Hero slideshow">
     <button type="button" aria-label="Previous slide" onClick={()=>navigate(-1)}><ArrowLeft size={18} aria-hidden/></button>
     <button type="button" aria-label={paused?"Play slideshow":"Pause slideshow"} onClick={()=>{setPaused(!paused);setAnnouncement(paused?"Slideshow playing":"Slideshow paused")}}>{paused?<Play size={15} aria-hidden/>:<Pause size={16} aria-hidden/>}</button>
     <button type="button" aria-label="Next slide" onClick={()=>navigate(1)}><ArrowRight size={18} aria-hidden/></button>
    </div>
    <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
   </div>
  </div>
 </section>;
}
