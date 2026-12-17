"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ClipboardList, LogOut, Plus, Sprout } from "lucide-react";
import { AuthError, AuthField, actionClass, fieldClass, linkClass, PrivacyAgreement } from "../(auth)/auth-fields";
import { plateauLgas } from "@/lib/ilms-auth";

type Account = {id:string;fullName:string;role:string;onboardingComplete:boolean;farmName:string|null;community:string|null;lga:string|null;species:string[]};
type Farm = {id:string;name:string;district:string;active:boolean;farm_type:string};
type Animal = {id:string;name:string;species:string;kind:"group"|"individual";unidentified_count:number};
type RecordLine = {id:string;animal_id:string|null;activity:string;effective_on:string;quantity:string;unit:string|null;note:string|null};
const speciesChoices = [["cattle","Cattle"],["goats","Goats"],["sheep","Sheep"],["poultry","Poultry"],["pigs","Pigs"],["rabbits","Rabbits"],["other","Other approved livestock"]];
const speciesName = (name:string) => speciesChoices.find(([id])=>id===name)?.[1]||name;
const dayInPlateau = () => {
  const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  return ["year","month","day"].map(k=>parts.find(x=>x.type===k)?.value).join("-");
};

async function request<T>(action:string,input:Record<string,unknown>={}) {
  const response=await fetch("/api/farmer-preview",{method:"POST",credentials:"same-origin",cache:"no-store",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({action,input})});
  const body=await response.json().catch(()=>({error:"The preview backend did not respond."}));
  if(!response.ok)throw new Error(body.error||"Something went wrong. Try again.");
  return body as T;
}

function Panel({title,children}:{title:string;children:ReactNode}){
  return <section aria-label={title} className="min-w-0 rounded-2xl bg-white p-5 shadow-[0_1px_12px_#24362612] sm:p-6">
    <h2 className="mb-4 text-xl font-semibold">{title}</h2>{children}
  </section>;
}
function FieldSelect({label,name,children,onChange}:{label:string;name:string;children:ReactNode;onChange?:(value:string)=>void}){
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold">{label}<select name={name} className={fieldClass} onChange={e=>onChange?.(e.target.value)} required>{children}</select></label>;
}

export function FarmerPreview({initialRegister}:{initialRegister:boolean}) {
  const [account,setAccount]=useState<Account|null>(null),[farms,setFarms]=useState<Farm[]>([]);
  const [farmId,setFarmId]=useState(""),[animals,setAnimals]=useState<Animal[]>([]),[records,setRecords]=useState<RecordLine[]>([]);
  const [offset,setOffset]=useState(0),[loadingFarm,setLoadingFarm]=useState(false);
  const [newAccount,setNewAccount]=useState(initialRegister),[starting,setStarting]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[animalKind,setAnimalKind]=useState("individual");
  const [animalSpecies,setAnimalSpecies]=useState(""),[activity,setActivity]=useState("weight");
  const pendingKey=useRef<Record<string,{data:string;key:string}>>({});
  const generation=useRef(0), mounted=useRef(false), locked=useRef(false);
  const selectedFarm=farms.find(f=>f.id===farmId);
  const loadFarm=useCallback(async(id:string,nextOffset=0)=>{
    const attempt=++generation.current;
    setLoadingFarm(true);
    try {
      const result=await request<{animals:Animal[];records:RecordLine[]}>("farm",{farmId:id,offset:nextOffset});
      if(attempt===generation.current){setAnimals(result.animals);setRecords(result.records);setOffset(nextOffset);}
    } finally {if(attempt===generation.current)setLoadingFarm(false);}
  },[]);
  const loadSession=useCallback(async()=>{
    const data=await request<{session:Account|null;farms?:Farm[]}>("session");
    setAccount(data.session);
    const active=(data.farms||[]).filter(f=>f.active&&f.farm_type==="livestock");
    setFarms(active);
    if(active.length){
      setFarmId(active[0].id);
      await loadFarm(active[0].id);
    } else {
      generation.current++;setFarmId("");setAnimals([]);setRecords([]);
    }
  },[loadFarm]);
  useEffect(()=>{
    if(mounted.current)return;mounted.current=true;
    void loadSession().catch(e=>setError(e.message)).finally(()=>setStarting(false));
  },[loadSession]);
  async function work(fn:()=>Promise<void>){
    if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");
    try{await fn();}catch(e){setError(e instanceof Error?e.message:"Couldn’t save this change.");}
    finally{locked.current=false;setBusy(false);}
  }
  function form(e:FormEvent<HTMLFormElement>, fn:(values:FormData,elm:HTMLFormElement)=>Promise<void>) {
    e.preventDefault();const elm=e.currentTarget, data=new FormData(elm);
    void work(()=>fn(data,elm));
  }
  async function mutation(action:string,input:Record<string,unknown>){
    const data=JSON.stringify(input), previous=pendingKey.current[action];
    const key=previous?.data===data?previous.key:crypto.randomUUID();
    pendingKey.current[action]={data,key};
    await request(action,{...input,idempotency_key:key});
    delete pendingKey.current[action];
  }

  return <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
    <header className="border-b border-[#e1e7dd] bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 whitespace-nowrap text-lg font-bold"><Sprout size={21} aria-hidden/> L-PRES</Link>
        <div className="flex items-center gap-3"><span className="rounded-full bg-[#edf3e9] px-3 py-1 text-xs font-semibold">Farmer preview</span>
        {account&&<button className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#244b35]" disabled={busy} onClick={()=>void work(async()=>{
          await request("logout");generation.current++;setAccount(null);setFarms([]);setFarmId("");setAnimals([]);setRecords([]);setNotice("Signed out.");
        })}><LogOut size={15} aria-hidden/> Sign out</button>}</div>
      </div>
    </header>
    <main className="mx-auto max-w-6xl space-y-5 px-4 py-7 sm:px-6">
      <p className="rounded-xl bg-[#edf3e9] px-4 py-3 text-sm text-[#405341]">This preview saves to the real L-PRES database. Only add records you’re authorized to enter.</p>
      <AuthError error={error}/>{notice&&<p role="status" className="font-medium text-[#244b35]">{notice}</p>}
      {starting?<p role="status">Checking your session…</p>:!account?
        <div className="mx-auto max-w-md">
          <Panel title={newAccount?"Create a farmer account":"Sign in"}>
            <form className="space-y-4" onSubmit={e=>form(e,async f=>{
              const common={phone:String(f.get("phone")),password:String(f.get("password"))};
              await request(newAccount?"register":"login",newAccount?{...common,fullName:String(f.get("name")),acceptedPrivacy:f.get("privacy")==="on"}:common);
              await loadSession();
            })}>
              {newAccount&&<AuthField label="Full name" name="name" autoComplete="name" required maxLength={120}/>}
              <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" required/>
              <AuthField label="Password" name="password" type="password" autoComplete={newAccount?"new-password":"current-password"} required minLength={8} maxLength={128}/>
              {newAccount&&<PrivacyAgreement/>}
              <button className={actionClass} disabled={busy}>{busy?"Please wait…":newAccount?"Create account":"Sign in"}</button>
            </form>
            <button type="button" disabled={busy} className={`mt-4 text-sm ${linkClass}`} onClick={()=>{setError("");setNewAccount(v=>!v);}}>{newAccount?"Already registered? Sign in":"New farmer? Create an account"}</button>
          </Panel>
        </div>:
        !account.onboardingComplete?<Panel title="Set up your farm profile">
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={e=>form(e,async f=>{
            await request("onboarding",{farmName:String(f.get("farmName")),lga:String(f.get("lga")),community:String(f.get("community")),species:f.getAll("species")});
            await loadSession();
          })}>
            <AuthField label="Farm name" name="farmName" required maxLength={120}/>
            <FieldSelect label="Local government area" name="lga"><option value="">Choose an area</option>{plateauLgas.map(x=><option key={x}>{x}</option>)}</FieldSelect>
            <AuthField label="Community" name="community" required maxLength={120}/>
            <fieldset><legend className="text-sm font-semibold">Species raised</legend><div className="mt-2 grid grid-cols-2 gap-2">{speciesChoices.map(([code,name])=><label key={code} className="flex gap-2 text-sm"><input type="checkbox" name="species" value={code}/>{name}</label>)}</div></fieldset>
            <div><button className={actionClass} disabled={busy}>Save farm profile</button></div>
          </form>
        </Panel>:!selectedFarm?<Panel title="Create your farm">
          <p className="mb-4 text-sm text-[#526451]">{account.farmName} · {account.community}, {account.lga}</p>
          <button className={actionClass} disabled={busy} onClick={()=>void work(async()=>{await request("create-farm");await loadSession();setNotice("Farm created.");})}>Create farm</button>
        </Panel>:<>
          <div className="flex flex-wrap items-center justify-between gap-4"><div>
            <h1 className="text-3xl font-bold">{selectedFarm.name}</h1>
            <p className="mt-1 text-sm text-[#526451]">{selectedFarm.district} · {account.fullName}</p></div>
            {farms.length>1&&<FieldSelect label="Switch farm" name="selectFarm" onChange={id=>void work(async()=>{setFarmId(id);setAnimals([]);setRecords([]);await loadFarm(id);})}>{farms.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</FieldSelect>}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Register an animal">
            <form key={farmId} className="grid gap-3 sm:grid-cols-2" onSubmit={e=>form(e,async(f,elm)=>{
              await mutation("animal",{farmId,name:String(f.get("animalName")),species:String(f.get("animalSpecies")),kind:animalKind,count:animalKind==="group"?Number(f.get("count")):1,
                identifier:String(f.get("identifier")||"")||undefined,other_species:String(f.get("other_species")||"")||undefined});
              elm.reset();setAnimalKind("individual");setAnimalSpecies("");await loadFarm(farmId);setNotice("Animal registered.");
            })}>
              <AuthField label="Animal name" name="animalName" required maxLength={120}/>
              <FieldSelect label="Animal species" name="animalSpecies" onChange={setAnimalSpecies}><option value="">Choose a species</option>{speciesChoices.map(([x,label])=><option key={x} value={x}>{label}</option>)}</FieldSelect>
              <FieldSelect label="Registration type" name="kind" onChange={setAnimalKind}><option value="individual">Individual</option><option value="group">Group</option></FieldSelect>
              {animalKind==="group"?<AuthField label="Number of animals" name="count" type="number" min={1} max={1000000} required/>:<AuthField label="Ear tag (optional)" name="identifier" maxLength={100}/>}
              {animalSpecies==="other"&&<AuthField label="Other species name" name="other_species" required minLength={2} maxLength={80}/>}
              <div className="sm:col-span-2"><button className={actionClass} disabled={busy||loadingFarm}><Plus size={16} className="mr-1" aria-hidden/> Register animal</button></div>
            </form>
          </Panel>
          <Panel title="Save a farm record">
            <form key={farmId} className="grid gap-3 sm:grid-cols-2" onSubmit={e=>form(e,async(f,elm)=>{
              await mutation("record",{farmId,animal_id:String(f.get("animal_id")),activity,effective_on:String(f.get("effective_on")),
                quantity:String(f.get("quantity")),note:String(f.get("note")||"")||undefined});
              elm.reset();setActivity("weight");await loadFarm(farmId);setNotice("Farm record saved.");
            })}>
              <FieldSelect label="Record type" name="activity" onChange={setActivity}><option value="weight">Weight</option><option value="breeding">Breeding</option></FieldSelect>
              <FieldSelect label="Animal for record" name="animal_id"><option value="">Choose an animal</option>{animals.filter(a=>activity!=="weight"||a.kind==="individual").map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</FieldSelect>
              <AuthField label="Record date" name="effective_on" type="date" max={dayInPlateau()} defaultValue={dayInPlateau()} required/>
              <AuthField label={activity==="weight"?"Weight (kg)":"Number recorded"} name="quantity" type="number" min="0.001" step="0.001" max="99999999" required/>
              <label className="grid gap-1.5 text-sm font-semibold sm:col-span-2">Record note (optional)<textarea name="note" className={fieldClass} maxLength={500}/></label>
              <div className="sm:col-span-2"><button className={actionClass} disabled={busy||loadingFarm||!animals.some(a=>activity!=="weight"||a.kind==="individual")}><ClipboardList size={16} className="mr-1" aria-hidden/> Save record</button></div>
            </form>
          </Panel></div>
          <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Your animals">
            {loadingFarm&&<p role="status" className="text-sm">Loading farm…</p>}
            {!loadingFarm&&!animals.length&&<p className="text-sm text-[#526451]">No active animals yet.</p>}
            <ul className="divide-y divide-[#e1e7dd]">{animals.map(a=><li key={a.id} className="py-2"><p className="font-semibold break-words">{a.name}</p><p className="text-sm text-[#526451]">{speciesName(a.species)} · {a.kind==="group"?`${a.unidentified_count} unidentified`:"Individual"}</p></li>)}</ul>
          </Panel>
          <Panel title="Saved farm records">
            {!loadingFarm&&!records.length&&<p className="text-sm text-[#526451]">No records on this page.</p>}
            <ul className="divide-y divide-[#e1e7dd]">{records.map(r=><li key={r.id} className="py-2">
              <p className="font-semibold capitalize">{r.activity.replaceAll("_"," ")}{r.unit? ` · ${r.quantity} ${r.unit}`:""}</p>
              <p className="text-sm text-[#526451]">{r.effective_on}{animals.find(a=>a.id===r.animal_id)?.name?` · ${animals.find(a=>a.id===r.animal_id)?.name}`:""}</p>
              {r.note&&<p className="break-words text-sm">{r.note}</p>}
            </li>)}</ul>
            {(offset>0||records.length===25)&&<div className="mt-3 flex gap-4 text-sm"><button className={linkClass} disabled={busy||offset===0} onClick={()=>void work(()=>loadFarm(farmId,offset-25))}>Newer records</button><button className={linkClass} disabled={busy||records.length<25} onClick={()=>void work(()=>loadFarm(farmId,offset+25))}>Older records</button></div>}
          </Panel></div>
        </>}
    </main>
  </div>;
}
