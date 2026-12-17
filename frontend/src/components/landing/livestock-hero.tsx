"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown,ArrowLeft,ArrowRight,MapPin,Pause,Play } from "lucide-react";
import { useEffect,useRef,useState } from "react";
import "./livestock-hero.css";

const slides=[
 {src:"/images/hero/collar.webp",label:"Livestock tracking",placement:"70% center"},
 {src:"/images/hero/herd.webp",label:"Herd management",placement:"67% center"},
 {src:"/images/hero/field.webp",label:"Support for farmers",placement:"69% center"},
] as const;
const duration=6400;

export function LivestockHero(){
 const hero=useRef<HTMLElement>(null);
 const [active,setActive]=useState(0);
 const [paused,setPaused]=useState(false);
 const [visible,setVisible]=useState(true);
 const [pageVisible,setPageVisible]=useState(true);
 const [announce,setAnnounce]=useState("");
 const [available,setAvailable]=useState<number[]>([0]);

 useEffect(()=>{
  const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
  const respectMotion=()=>{if(motion.matches)setPaused(true)};
  respectMotion();motion.addEventListener("change",respectMotion);
  const check=()=>setPageVisible(!document.hidden);
  check();document.addEventListener("visibilitychange",check);
  const root=hero.current;
  const observer=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{threshold:.1}):null;
  if(root)observer?.observe(root);
  return ()=>{motion.removeEventListener("change",respectMotion);document.removeEventListener("visibilitychange",check);observer?.disconnect()};
 },[]);
 useEffect(()=>{
  if(paused||!visible||!pageVisible||available.length<2)return;
  const timer=window.setTimeout(()=>{
   const next=(active+1)%slides.length;
   const candidate=available.includes(next)?next:available.find(index=>index!==active);
   if(candidate!==undefined)setActive(candidate);
  },duration);
  return ()=>window.clearTimeout(timer);
 },[active,paused,visible,pageVisible,available]);

 function navigate(index:number){
  const next=(index+slides.length)%slides.length;
  setPaused(true);setActive(next);setAnnounce("Slide "+(next+1)+" of "+slides.length+": "+slides[next].label);
 }

 return <section ref={hero} className="field-hero" aria-labelledby="landing-title" data-slide={active+1}>
  <div className="field-hero-media" aria-hidden="true">{slides.map((slide,i)=>
   <div key={slide.src} className="field-hero-frame" data-active={i===active}>
    <Image fill priority={i===0} loading={i===0?undefined:"lazy"} unoptimized src={slide.src} alt="" sizes="100vw"
      style={{objectPosition:slide.placement}} onLoad={()=>setAvailable(old=>old.includes(i)?old:[...old,i].sort())}/>
   </div>
  )}</div>
  <div className="field-hero-tint" aria-hidden="true"/>
  <div className="field-hero-inner">
   <div className="field-hero-copy">
    <p className="field-hero-eyebrow"><MapPin size={15} aria-hidden/> Plateau State, Nigeria</p>
    <h1 id="landing-title">Know your herd.<br/><em>Protect its future.</em></h1>
    <p className="field-hero-description">Keep livestock records, report health concerns early, and see the last reported location from supported trackers.</p>
    <div className="field-hero-actions">
     <Link href="/register" className="field-hero-cta">Create a farmer account <ArrowRight size={17} aria-hidden/></Link>
     <Link href="#features" className="field-hero-explore">Explore ILMS <ArrowDown size={16} aria-hidden/></Link>
    </div>
   </div>
   <div className="field-hero-footer">
    <div className="field-hero-index" aria-hidden="true"><strong>0{active+1}<span> / 03</span></strong><div className="field-hero-divider"/><span>{slides[active].label}</span></div>
    <div className="field-hero-controls" role="group" aria-label="Hero slideshow">
     <button type="button" aria-label="Previous slide" onClick={()=>navigate(active-1)}><ArrowLeft size={18} aria-hidden/></button>
     <button type="button" aria-label={paused?"Play slideshow":"Pause slideshow"} onClick={()=>{setPaused(!paused);setAnnounce(paused?"Slideshow playing":"Slideshow paused")}}>{paused?<Play size={15} aria-hidden/>:<Pause size={16} aria-hidden/>}</button>
     <button type="button" aria-label="Next slide" onClick={()=>navigate(active+1)}><ArrowRight size={18} aria-hidden/></button>
    </div>
    <p className="sr-only" role="status" aria-live="polite">{announce}</p>
   </div>
  </div>
 </section>;
}
