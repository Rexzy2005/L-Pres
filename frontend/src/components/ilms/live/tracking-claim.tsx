"use client";

import { useRef,useState,type FormEvent } from "react";
import { Plus,ShieldCheck } from "lucide-react";
import { live,LiveError } from "@/lib/ilms-live-client";
import { action,card,Failure,field,Field,grid,Header,secondary } from "./tracking-layout";
import { errorText,farmPath } from "./tracking-types";

export function ClaimTracker({farmId,onClaim}:{farmId:string;onClaim:(id:string)=>void}){
 const [open,setOpen]=useState(false);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const locked=useRef(false);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(locked.current)return;
  const form=e.currentTarget;
  const input=new FormData(form);
  const code=String(input.get("registration_code")??"").trim(),secret=String(input.get("claim_secret")??"").trim();
  if(!code||!secret){setError("Enter the registration code and claim secret from your installer.");return;}
  locked.current=true;setBusy(true);setError("");
  try{
   const result=await live<{device_id:string}>(farmPath(farmId,"/claim"),{method:"POST",data:{registration_code:code,claim_secret:secret}});
   if(!result.device_id){setError("ILMS did not return a tracker ID. Refresh your list before trying again.");return;}
   form.reset();setOpen(false);onClaim(result.device_id);
  }catch(e){
   if(e instanceof LiveError&&(e.status===400||e.status===401||e.status===403||e.status===404||e.status===405))setError("ILMS could not verify this claim. Check the code and secret from your installer.");
   else setError(errorText(e));
  }
  finally{locked.current=false;setBusy(false);}
 }
 if(!open)return <div><button type="button" className={secondary} onClick={()=>{setError("");setOpen(true)}}><Plus size={17}/> Claim a tracker</button></div>;
 return <section className={card}>
  <Header title="Claim a tracker" detail="Use the registration code and private claim secret issued by your installer."/>
  <form onSubmit={submit} className={grid}>
   <Field label="Registration code"><input name="registration_code" className={field} maxLength={120} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" required/></Field>
   <Field label="Claim secret"><input type="password" name="claim_secret" className={field} maxLength={256} autoComplete="off" required/></Field>
   <div className="flex flex-wrap gap-2 sm:col-span-2">
    <button className={action} type="submit" disabled={busy}><ShieldCheck size={17}/> {busy?"Verifying…":"Verify and claim"}</button>
    <button className={secondary} type="button" disabled={busy} onClick={()=>setOpen(false)}>Cancel</button>
   </div>
   <div className="sm:col-span-2"><Failure text={error}/></div>
  </form>
 </section>;
}
