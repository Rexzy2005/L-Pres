"use client";
import type { FormEvent } from "react";
import type { View } from "@/lib/ilms/domain";
import type { CustodyView } from "@/lib/ilms/custody";
import { Panel,Empty,type Run } from "./operations-panel";

export function CustodyPanel({data,transfer,run}:{data:View;transfer:CustodyView;run:Run}){
 const identity=data.user.id;
 const livestock=data.animals.filter(a=>a.owner===identity&&a.state==="active"&&(a.tag||a.untagged>0));
 async function send(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const form=e.currentTarget,values=new FormData(form);
  if(await run("custody.offer",{animal:String(values.get("animal")),code:String(values.get("code")),quantity:String(values.get("quantity"))}))form.reset();
 }
 return <Panel title="Transfer livestock custody" description="Transfer identified animals or untagged group stock only after the receiving farmer approves. Tracking history stays with the original owner.">
 <details><summary>Receive an animal</summary><p>Give your single-use receiving code to the sending farmer. It expires after 24 hours.</p>{transfer.code&&<p><strong>Receiving code:</strong> <code>{transfer.code}</code></p>}<button type="button" className="ilms-secondary" onClick={()=>void run("custody.code",{})}>{transfer.code?"Replace receiving code":"Generate receiving code"}</button></details>
 <details><summary>Send an animal</summary><form className="ilms-form" onSubmit={send}><label>Animal or group<select name="animal" required><option value="">Choose an animal</option>{livestock.map(a=><option key={a.id} value={a.id}>{a.name} · {a.tag||a.untagged+" untagged"}</option>)}</select></label><label>Number to transfer<input type="number" name="quantity" defaultValue={1} min={1} required/></label><label>Receiving code<input name="code" autoComplete="off" required maxLength={12} minLength={12}/></label><div><button className="ilms-primary" disabled={!livestock.length}>Request transfer</button></div></form></details>
 {!transfer.offers.length&&<Empty>No custody transfers to show.</Empty>}<div className="ilms-list">{transfer.offers.map(o=><article className="ilms-entry" key={o.id}><header><h3>{o.name} · {o.species} · {o.quantity??1}</h3><span className="ilms-tag">{o.stage}</span></header><p>{o.to===identity?"From ":"To "}{o.counterparty}</p>{o.stage==="Pending"&&<div className="ilms-actions">{o.to===identity?<><button className="ilms-primary" type="button" onClick={()=>void run("custody.accept",{id:o.id})}>Accept custody</button><button className="ilms-secondary" type="button" onClick={()=>void run("custody.decline",{id:o.id})}>Decline</button></>:<button className="ilms-secondary" type="button" onClick={()=>void run("custody.cancel",{id:o.id})}>Cancel request</button>}</div>}</article>)}</div></Panel>
}
