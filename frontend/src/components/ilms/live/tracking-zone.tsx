"use client";

import { useRef,useState,type FormEvent } from "react";
import { LocateFixed,MapPin,Plus,Shield,X } from "lucide-react";
import { Select } from "@/components/ilms/select";
import { action,card,dismiss,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { type Point,type Zone,stamp } from "./tracking-types";

type Vertex={id:number;latitude:string;longitude:string};
function initial(zone:Zone|null):Vertex[]{
 if(zone?.shape==="polygon"){
  const ring=zone.boundary.coordinates[0]??[];
  return ring.slice(0,-1).map(([longitude,latitude],id)=>({id,longitude:String(longitude),latitude:String(latitude)}));
 }
 return [0,1,2].map(id=>({id,latitude:"",longitude:""}));
}
export function TrackingZone({zone,position,busy,save,remove,polygonEnabled}:{
 zone:Zone|null;position:Point|null;busy:boolean;save:(data:unknown)=>void;remove:()=>void;polygonEnabled:boolean;
}){
 const initialVertices=initial(zone);
 const [shape,setShape]=useState<"circle"|"polygon">(zone?.shape??"circle");
 const [vertices,setVertices]=useState(initialVertices);
 const [error,setError]=useState("");
 const [confirmRemove,setConfirmRemove]=useState(false);
 const [locating,setLocating]=useState(false);
 const [capture,setCapture]=useState("");
 const next=useRef(initialVertices.length);
 const form=useRef<HTMLFormElement>(null);
 const circle=zone?.shape!=="polygon"?zone:null;
 function changeVertex(id:number,fieldName:"latitude"|"longitude",value:string){
  setVertices(old=>old.map(v=>v.id===id?{...v,[fieldName]:value}:v));
 }
 function usePhoneLocation(){
  setCapture("");
  if(!navigator.geolocation){setCapture("Phone location is unavailable. Enter the coordinates instead.");return;}
  const targetShape=shape;
  setLocating(true);
  navigator.geolocation.getCurrentPosition(({coords})=>{
   setLocating(false);
   const latitude=coords.latitude.toFixed(6),longitude=coords.longitude.toFixed(6);
   if(targetShape==="circle"){
    const lat=form.current?.elements.namedItem("latitude"),lon=form.current?.elements.namedItem("longitude");
    if(lat instanceof HTMLInputElement&&lon instanceof HTMLInputElement){lat.value=latitude;lon.value=longitude;}
   }else{
    const id=next.current++;
    setVertices(rows=>{
     const blank=rows.find(v=>!v.latitude&&!v.longitude);
     if(blank)return rows.map(v=>v.id===blank.id?{...v,latitude,longitude}:v);
     return rows.length<100?[...rows,{id,latitude,longitude}]:rows;
    });
   }
   setCapture(`Phone position added (about ${Math.round(coords.accuracy)} m accuracy). Review it before saving.`);
  },()=>{
   setLocating(false);
   setCapture("Could not get your phone location. Check permission or enter the coordinates instead.");
  },{enableHighAccuracy:true,timeout:12000,maximumAge:0});
 }
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  setError("");setConfirmRemove(false);
  const data=new FormData(e.currentTarget);
  const name=String(data.get("name")??"").trim();
  if(!name){setError("Enter a name for the safe zone.");return;}
  if(shape==="circle"){
   const lat=data.get("latitude"),lon=data.get("longitude"),radius=data.get("radius_m");
   if(lat===""||lat===null||lon===""||lon===null||radius===""||radius===null){setError("Enter a centre and radius for the safe zone.");return;}
   save({name,latitude:Number(lat),longitude:Number(lon),radius_m:Number(radius)});return;
  }
  if(vertices.length<3||vertices.some(v=>v.latitude.trim()===""||v.longitude.trim()==="")){setError("Enter at least three numbered corners, in the order they follow the boundary.");return;}
  const coordinates=vertices.map(v=>[Number(v.longitude),Number(v.latitude)]);
  if(coordinates.some(([lon,lat])=>!Number.isFinite(lon)||!Number.isFinite(lat)||Math.abs(lon)>180||Math.abs(lat)>85)){
   setError("Check the latitude and longitude of each corner.");return;
  }
  if(new Set(coordinates.map(c=>c.join(","))).size!==coordinates.length){setError("Each corner should be different. ILMS automatically connects the last corner back to the first.");return;}
  save({name,shape,boundary:{type:"Polygon",coordinates:[[...coordinates,coordinates[0]]]}});
 }
 const fix=position?.latitude!=null&&position.longitude!=null&&Number.isFinite(position.latitude)&&Number.isFinite(position.longitude);
 return <section className={card}>
  <Header title="Safe zone" detail="ILMS checks this boundary when it receives a suitable GPS fix. A save does not confirm that the collar has applied it."/>
  <form ref={form} onSubmit={submit} className={grid}>
   <Field label="Zone name"><input name="name" className={field} maxLength={120} required defaultValue={zone?.name??""}/></Field>
   {(polygonEnabled||zone?.shape==="polygon")&&<Select label="Boundary shape" value={shape} onValueChange={v=>{if(!locating){setShape(v==="polygon"?"polygon":"circle");setCapture("");}}} options={[{value:"circle",label:"Circle around a point"},{value:"polygon",label:"Mark boundary corners"}]}/>}
   {shape==="circle"?<>
    <Field label="Radius in metres"><input name="radius_m" className={field} type="number" min="10" max="100000" step="any" required defaultValue={circle?.radius_m}/></Field>
    <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
     <Field label="Latitude"><input name="latitude" className={field} type="number" min="-85" max="85" step="any" required defaultValue={circle?.latitude}/></Field>
     <Field label="Longitude"><input name="longitude" className={field} type="number" min="-180" max="180" step="any" required defaultValue={circle?.longitude}/></Field>
    </div>
    {fix&&<div className="flex flex-col items-start gap-1 sm:col-span-2">
     <button type="button" className={secondary} disabled={busy} onClick={()=>{
      const latitude=form.current?.elements.namedItem("latitude"),longitude=form.current?.elements.namedItem("longitude");
      if(latitude instanceof HTMLInputElement&&longitude instanceof HTMLInputElement&&position?.latitude!=null&&position.longitude!=null){
       latitude.value=String(position.latitude);longitude.value=String(position.longitude);latitude.focus();
      }
     }}><MapPin size={16}/> Use last known fix</button>
     <p className="text-xs text-[#527063]">Reported {stamp(position.at)}. Check the position before saving.</p>
    </div>}
   </>:<fieldset className="min-w-0 space-y-3 sm:col-span-2">
    <legend className="text-sm font-semibold text-[#244534]">Boundary corners</legend>
    <p className="text-sm text-[#4d675a]">Add corners in order as you walk the boundary, or enter their coordinates. ILMS connects the last corner to the first.</p>
    <ol className="grid gap-3">{vertices.map((vertex,index)=><li key={vertex.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 rounded-lg bg-[#f2f6f1] p-2">
     <Field label={`Latitude ${index+1}`}><input className={field} type="number" min="-85" max="85" step="any" required value={vertex.latitude} onChange={e=>changeVertex(vertex.id,"latitude",e.target.value)}/></Field>
     <Field label={`Longitude ${index+1}`}><input className={field} type="number" min="-180" max="180" step="any" required value={vertex.longitude} onChange={e=>changeVertex(vertex.id,"longitude",e.target.value)}/></Field>
     <button type="button" className={secondary} aria-label={`Remove corner ${index+1}`} disabled={vertices.length<=3||busy} onClick={()=>setVertices(v=>v.filter(x=>x.id!==vertex.id))}><X size={16}/></button>
    </li>)}</ol>
    <button type="button" className={secondary} disabled={busy||vertices.length>=100} onClick={()=>{const id=next.current++;setVertices(old=>[...old,{id,latitude:"",longitude:""}])}}><Plus size={16}/> Add corner</button>
   </fieldset>}
   <div className="space-y-1 sm:col-span-2">
    <button type="button" className={secondary} disabled={busy||locating||shape==="polygon"&&vertices.length>=100&&!vertices.some(v=>!v.latitude&&!v.longitude)} onClick={usePhoneLocation}>
     <LocateFixed size={16}/> {locating?"Finding phone position…":shape==="circle"?"Use phone position for centre":"Add corner from phone position"}
    </button>
    {capture&&<p role="status" className="text-xs text-[#527063]">{capture}</p>}
   </div>
   <div className="flex flex-wrap gap-2 sm:col-span-2">
    <button type="submit" className={action} disabled={busy||locating}><Shield size={16}/> {busy?"Saving…":"Save safe zone"}</button>
    {zone&&!confirmRemove&&<button type="button" className={secondary} disabled={busy} onClick={()=>setConfirmRemove(true)}>Remove zone</button>}
   </div>
   {confirmRemove&&<div className="space-y-2 rounded-lg bg-[#fff5f5] p-3 sm:col-span-2">
    <p className="text-sm text-[#8a262b]">Remove this boundary? ILMS will stop checking new fixes against it.</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={dismiss} disabled={busy} onClick={()=>{setConfirmRemove(false);remove()}}>Confirm removal</button><button type="button" className={secondary} onClick={()=>setConfirmRemove(false)}>Keep safe zone</button></div>
   </div>}
   {error&&<div className="sm:col-span-2"><Failure text={error}/></div>}
  </form>
 </section>;
}
