"use client";

import { useId,useState } from "react";
import { MapPin,Minus,Plus } from "lucide-react";
import { Empty,secondary } from "./tracking-layout";
import { type Point,type Zone,stamp } from "./tracking-types";

type Coordinate={latitude:number;longitude:number};
type Fix=Point&Coordinate;
const isFix=(p:Point):p is Fix=>p.kind==="position"&&p.latitude!==null&&p.longitude!==null&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude);
const wrap=(n:number)=>((n+180)%360+360)%360-180;
export function TrackingMap({records,latest,zone}:{records:Point[];latest:Point|null;zone:Zone|null}){
 const mark=useId();
 const [selected,setSelected]=useState<number>();
 const [zoom,setZoom]=useState(1);
 const points=Array.from(new Map([...records,...(latest?[latest]:[])].filter(isFix).map(p=>[p.cursor,p])).values())
  .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||b.cursor-a.cursor).slice(0,50);
 if(!points.length)return <Empty>No coordinates have been received for this pairing. A location is shown only after a valid tracker fix.</Empty>;
 const last=points[0],focus=points.find(p=>p.cursor===selected)??last;
 const lngScale=Math.max(0.01,Math.abs(Math.cos(last.latitude*Math.PI/180)));
 const circle=zone?.shape!=="polygon"&&zone?.enabled!==false?zone:null;
 const polygon=zone?.shape==="polygon"&&zone.enabled!==false?(zone.boundary?.coordinates[0]??[]).map(([longitude,latitude])=>({longitude,latitude})):[];
 const metresLat=circle?circle.radius_m/111320:0;
 const extents=points.map(p=>({x:wrap(p.longitude-last.longitude)*lngScale,y:p.latitude-last.latitude}));
 if(circle)extents.push({x:wrap(circle.longitude-last.longitude)*lngScale-metresLat,y:circle.latitude-last.latitude-metresLat},
  {x:wrap(circle.longitude-last.longitude)*lngScale+metresLat,y:circle.latitude-last.latitude+metresLat});
 extents.push(...polygon.map(p=>({x:wrap(p.longitude-last.longitude)*lngScale,y:p.latitude-last.latitude})));
 const xs=extents.map(p=>p.x),ys=extents.map(p=>p.y);
 const x0=(Math.min(...xs)+Math.max(...xs))/2,y0=(Math.min(...ys)+Math.max(...ys))/2;
 const scale=Math.min(330/Math.max(.0005,Math.max(...xs)-Math.min(...xs)),180/Math.max(.0005,Math.max(...ys)-Math.min(...ys)));
 const x=(p:Coordinate)=>240+(wrap(p.longitude-last.longitude)*lngScale-x0)*scale;
 const y=(p:Coordinate)=>130-(p.latitude-last.latitude-y0)*scale;
 const cx=zoom!==1?x(focus):240,cy=zoom!==1?y(focus):130,W=480/zoom,H=260/zoom;
 return <div className="space-y-3">
  <div className="relative overflow-hidden rounded-xl border border-[#d4e4d6] bg-[#eff6f1]">
   <svg role="img" aria-label="Private coordinate chart of tracker reports, with north at the top" className="block aspect-[24/13] w-full" viewBox={[(cx-W/2),(cy-H/2),W,H].join(" ")}>
    <defs><pattern id={mark} width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#c9ded0" strokeWidth="1"/></pattern></defs>
    <rect width="1440" height="780" x="-480" y="-260" fill={"url(#"+mark+")"}/>
    {circle&&<circle cx={x(circle)} cy={y(circle)} r={metresLat*scale} fill="#d7eede" fillOpacity=".75" stroke="#287950" strokeDasharray="6 4" strokeWidth="2" vectorEffect="non-scaling-stroke"/>}
    {polygon.length>=4&&<polygon points={polygon.map(p=>x(p)+","+y(p)).join(" ")} fill="#d7eede" fillOpacity=".75" stroke="#287950" strokeDasharray="6 4" strokeWidth="2" vectorEffect="non-scaling-stroke"/>}
    <polyline points={points.slice().reverse().map(p=>x(p)+","+y(p)).join(" ")} fill="none" stroke="#247258" strokeWidth="2.3" strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>
    {points.map(p=><circle key={p.cursor} cx={x(p)} cy={y(p)} r={(p===focus?8:4)/zoom} fill={p===focus?"#144f37":"#fff"} stroke="#216342" strokeWidth="2" vectorEffect="non-scaling-stroke"/>)}
   </svg>
   <span className="absolute left-2 top-2 rounded-md bg-white px-2 py-1 text-xs font-semibold text-[#284c3b]">↑ North</span>
   <div className="absolute right-2 top-2 flex gap-1"><button type="button" className={secondary} aria-label="Zoom in" disabled={zoom>=3} onClick={()=>setZoom(Math.min(3,zoom+.5))}><Plus size={16}/></button><button type="button" className={secondary} aria-label="Zoom out" disabled={zoom<=1} onClick={()=>setZoom(Math.max(1,zoom-.5))}><Minus size={16}/></button></div>
  </div>
  <div className="rounded-lg bg-[#f2f6f1] p-3 text-sm text-[#324f41]"><p className="flex items-center gap-2 font-semibold"><MapPin size={15}/> {focus.latitude.toFixed(5)}, {focus.longitude.toFixed(5)}</p><p className="mt-1">{stamp(focus.at)}{focus.accuracy_m!==null?" · Approx. "+focus.accuracy_m+" m accuracy":""}</p></div>
  <details><summary className="cursor-pointer text-sm font-semibold text-[#235640]">Choose a recorded position</summary><ol className="mt-2 divide-y divide-[#e3ebe4]">{points.map(p=><li key={p.cursor}><button type="button" onClick={()=>setSelected(p.cursor)} aria-pressed={p===focus} className="min-h-11 w-full rounded-lg px-3 text-left text-sm text-[#345549] aria-pressed:bg-[#e1efe5]">{stamp(p.at)} {p===last?" · Last known":""}</button></li>)}</ol></details>
  <p className="text-xs text-[#4e665b]">The lines join recorded positions; they do not show the route taken between them.</p>
 </div>
}
