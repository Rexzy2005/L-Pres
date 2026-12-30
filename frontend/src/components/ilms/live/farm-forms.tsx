"use client";

import {useState} from "react";
import {live} from "@/lib/ilms-live-client";
import {Select} from "../select";
import { Box,Field,SaveForm,input,opt,text,optional,today,human, type Animal,type Farm,type Species,type Stock } from "./farm-shared";

export const animalOptions=(animals:Animal[])=>animals.filter(a=>a.status==="active").map(a=>opt(a.name+" · "+human(a.species)+(a.kind==="group"?" (group)":"")+" · "+a.id.slice(0,8),a.id));
const inventory=["group_movement","inventory_correction","birth","mortality","acquisition","sale"];
const feed=["feeding","feed_purchase","feed_stock_opening","feed_stock_loss"];
const health=["illness","vaccination","treatment","recovery"];
const financial=["feed_purchase","expense","income","acquisition","sale","treatment","vaccination"];
const animalRequired=[...inventory,...health,"weight","breeding","production"];
const activityLabels={feeding:"Feed usage",feed_purchase:"Feed purchase",feed_stock_opening:"Opening feed stock",feed_stock_loss:"Feed stock loss",production:"Production",weight:"Weight observation",illness:"Illness observation",vaccination:"Vaccination",treatment:"Treatment",recovery:"Recovery",breeding:"Breeding",birth:"Birth",mortality:"Mortality",acquisition:"Acquisition",sale:"Completed sale",group_movement:"Move to group",inventory_correction:"Correct group count",expense:"Expense",income:"Income"};
export const activityOptions=Object.entries(activityLabels).map(([k,v])=>opt(v,k));

export function FarmProfileForm({farm,species, district,refresh}:{farm?:Farm;species:Species[];district?:string;refresh:(created?:Farm)=>void}){
 const initial=farm?.preferences.species??[];
 return <Box title={farm?"Farm details":"Register a farm"}><SaveForm label={farm?"Update farm":"Register farm"} onSave={async values=>{
  const payload={name:text(values,"name"),community:text(values,"community"),species:values.getAll("species").map(String)};
  if(farm){
   await live("/farms/"+farm.id,{method:"PATCH",data:payload});
   refresh();
  }else{
   refresh(await live<Farm>("/farms",{method:"POST",data:{...payload,district:text(values,"district")}}));
  }
 }}>
 <Field label="Farm name"><input name="name" className={input} required maxLength={120} defaultValue={farm?.name}/></Field>
 <Field label="Community"><input name="community" className={input} required maxLength={100} defaultValue={farm?.community}/></Field>
 {!farm&&<Field label="Local government area"><input name="district" className={input} required maxLength={100} defaultValue={district} readOnly={!!district}/></Field>}
 <div className="col-span-full grid grid-cols-2 gap-2"><p className="col-span-full text-sm font-semibold">Livestock species preferences</p>{species.map(s=><label className="flex items-center gap-2 text-sm" key={s.code}><input type="checkbox" value={s.code} name="species" defaultChecked={initial.includes(s.code)}/>{s.label}</label>)}</div>
 </SaveForm></Box>
}
export function RegisterAnimal({farm,species,animals,refresh}:{farm:Farm;species:Species[];animals:Animal[];refresh:()=>void}){
 const [kind,setKind]=useState("individual"),[sp,setSpecies]=useState(""),[group,setGroup]=useState("");
 const groupAnimal=animals.find(a=>a.id===group);
 return <Box title="Register livestock"><SaveForm label="Register livestock" disabled={!species.length} onSave={async (values,idempotency_key)=>{
  await live("/farms/"+farm.id+"/animals",{method:"POST",data:{
    name:text(values,"name"),species:groupAnimal?.species??text(values,"species"),kind,
    count:kind==="group"?Number(text(values,"count")):1,
    group_id:group||undefined,group_purpose:group?text(values,"group_purpose"):undefined,
    identifier:optional(values,"identifier"),issuer:optional(values,"issuer"),breed:optional(values,"breed"),sex:optional(values,"sex"),
    born_on:optional(values,"born_on"),acquired_on:optional(values,"acquired_on"),acquisition_source:text(values,"acquisition_source"),
    weight_kg:optional(values,"weight_kg"),purpose:optional(values,"purpose"), other_species:optional(values,"other_species"),
    notes:optional(values,"notes"),cost:optional(values,"cost"),paid:optional(values,"paid"),idempotency_key,
  }});refresh();
 }}>
 <Select label="Register as" options={[opt("Individual","individual"),opt("Group","group")]} value={kind} onValueChange={v=>{setKind(v);setGroup("")}}/>
 <Field label="Name"><input name="name" className={input} maxLength={120} required/></Field>
 {kind==="individual"&&<Select label="Link to an existing group" options={[opt("No group",""),...animalOptions(animals.filter(a=>a.kind==="group"))]} value={group} onValueChange={setGroup}/>}
 {groupAnimal?<><p className="self-center text-sm text-stone-700">Species: {human(groupAnimal.species)}</p><Select label="Group association" name="group_purpose" options={[opt("Identify an animal already counted","identify_existing"),opt("Add a newly acquired or born animal","new_animal")]} required/></>:<Select name="species" label="Species" value={sp} onValueChange={setSpecies} options={species.map(s=>opt(s.label,s.code))} required/>}
 {!group&&sp==="other"&&<Field label="Approved livestock species"><input name="other_species" className={input} maxLength={80} required/></Field>}
 {kind==="group"&&<Field label="Starting headcount"><input name="count" className={input} type="number" min="1" max="1000000" step="1" required/></Field>}
 <Field label="Identifier (optional)"><input name="identifier" className={input} maxLength={100}/></Field>
 <Field label="Identifier issuer (optional)"><input name="issuer" className={input} maxLength={100}/></Field>
 <Field label="Breed (optional)"><input name="breed" className={input} maxLength={100}/></Field>
 <Select name="sex" label="Sex (optional)" options={[opt("Not recorded",""),opt("Female","female"),opt("Male","male"),...(kind==="group"?[opt("Mixed","mixed")]:[])]}/>
 <Field label="Birth date (optional)"><input name="born_on" className={input} type="date" max={today()}/></Field>
 <Field label="Acquisition date (optional)"><input name="acquired_on" className={input} type="date" max={today()}/></Field>
 <Select name="acquisition_source" label="Origin" defaultValue="acquired" options={[opt("Acquired or existing stock","acquired"),opt("Born on farm","born")]} required/>
 {kind==="individual"&&<Field label="Weight (kg, optional)"><input name="weight_kg" type="number" min="0.001" step="0.001" className={input}/></Field>}
 {!group&&<><Field label="Acquisition cost (₦, optional)"><input name="cost" type="number" min="0.01" step="0.01" className={input}/></Field><Field label="Amount paid (₦, optional)"><input name="paid" type="number" min="0" step="0.01" className={input}/></Field></>}
 <Field label="Production purpose (optional)"><input name="purpose" className={input} maxLength={100}/></Field>
 <Field label="Notes (optional)"><textarea name="notes" className={input} maxLength={500}/></Field>
 </SaveForm></Box>
}
export function RecordForm({farm,animals,species,stock,refresh,assisted=false}:{farm:Farm;animals:Animal[];species:Species[];stock:Stock[];refresh:()=>void;assisted?:boolean}){
 const [activity,setActivity]=useState(""),[selected,setSelected]=useState(""),[product,setProduct]=useState("");
 const animal=animals.find(a=>a.id===selected), item=species.find(s=>s.code===animal?.species);
 const needsAnimal=animalRequired.includes(activity), whole=inventory.includes(activity), movesFeed=feed.includes(activity), moneyRecord=financial.includes(activity), bareMoney=activity==="income"||activity==="expense";
 return <Box title={assisted?"Record an assisted observation":"Add a farm activity"}><SaveForm label="Save farm record" onSave={async (v,idempotency_key)=>{
  await live("/farms/"+farm.id+"/records",{method:"POST",data:{
   activity, effective_on:text(v,"effective_on"),animal_id:selected||undefined,target_animal_id:optional(v,"target_animal_id"),stock_id:optional(v,"stock_id"),
   quantity:text(v,"quantity")||"1",unit:optional(v,"unit"),product:product||undefined,note:optional(v,"note"),follow_up_on:optional(v,"follow_up_on"),
   amount:optional(v,"amount"),paid:optional(v,"paid"),adjustment:optional(v,"adjustment"),completed:activity==="sale"?v.has("completed"):undefined,
   consent_reference:optional(v,"consent_reference"),idempotency_key,
  }});refresh();
 }}>
 <Select label="Activity" name="activity" required value={activity} onValueChange={v=>{setActivity(v);setSelected("");setProduct("")}} options={assisted?activityOptions.filter(x=>["illness","vaccination","treatment","recovery","production","weight"].includes(x.value)):activityOptions}/>
 <Field label="Activity date"><input name="effective_on" type="date" className={input} defaultValue={today()} max={today()} required/></Field>
 <Select label="Animal or group" name="animal" required={needsAnimal} value={selected} onValueChange={v=>{setSelected(v);setProduct("")}} options={[...(needsAnimal?[]:[opt("Whole farm","")]),...animalOptions(animals)]}/>
 {activity==="group_movement"&&<Select label="Destination group" name="target_animal_id" required options={animalOptions(animals.filter(a=>a.kind==="group"&&a.id!==selected&&a.species===animal?.species))}/>}
 {activity==="inventory_correction"&&<Select label="Adjustment" name="adjustment" required options={[opt("Add","add"),opt("Remove","remove")]}/>}
 {movesFeed&&<Select label="Feed inventory item" name="stock_id" required={activity!=="feeding"} options={[...(activity==="feeding"?[opt("Grazing or feed outside inventory","")]:[]),...stock.map(s=>opt(s.name+" · "+s.unit,s.id))]}/>}
 {activity==="production"&&<><Select label="Production type" name="product" required value={product} onValueChange={setProduct} options={[...Object.entries(item?.production_units??{}).map(([k,v])=>opt(human(k)+" ("+v+")",k)),...(animal?[opt("Other","other")]:[])]}/>{product==="other"&&<Field label="Production unit"><input className={input} name="unit" maxLength={24} required/></Field>}</>}
 {(whole||movesFeed||activity==="production"||activity==="weight")&&<Field label={whole?"Headcount":activity==="weight"?"Weight (kg)":"Quantity"}><input className={input} name="quantity" type="number" min={whole?"1":"0.001"} max="1000000" step={whole?"1":"0.001"} required/></Field>}
 {!assisted&&moneyRecord&&<><Field label="Agreed total (₦)"><input name="amount" type="number" min="0.01" step="0.01" className={input} required={bareMoney}/></Field><Field label="Amount exchanged (₦, optional)"><input name="paid" type="number" min="0" step="0.01" className={input}/></Field></>}
 {activity==="sale"&&<label className="col-span-full flex gap-2 text-sm"><input name="completed" type="checkbox" required/>The sale was completed outside ILMS.</label>}
 {activity==="vaccination"&&<Field label="Follow-up date (optional)"><input name="follow_up_on" type="date" className={input}/></Field>}
 {assisted&&<Field label="Farmer authorization reference"><input name="consent_reference" className={input} minLength={3} maxLength={160} required/></Field>}
 <Field label={activity==="illness"?"Signs observed":"Notes"}><textarea className={input} name="note" required={["illness","inventory_correction"].includes(activity)} maxLength={500}/></Field>
 </SaveForm></Box>
}
