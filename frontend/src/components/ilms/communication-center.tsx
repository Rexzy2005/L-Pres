"use client";

import { useEffect,useState,useRef,type FormEvent } from "react";
import Link from "next/link";
import { Bell, CheckCheck, ChevronRight, Download, FileText, Inbox, MessageSquare, Paperclip, Send, X } from "lucide-react";
import { type View,type MessageAttachment } from "@/lib/ilms/domain";
import { type ConversationView,MESSAGE_ATTACHMENT_MAX,MESSAGE_ATTACHMENT_TYPES } from "@/lib/ilms/communications";
import { type Run,Empty,Panel } from "./operations-panel";
import { Select } from "./select";

const moment=(at:string)=>new Date(at).toLocaleString("en-NG",{timeZone:"Africa/Lagos",day:"numeric",month:"short",hour:"numeric",minute:"2-digit"});
function downloadable(file:MessageAttachment){
 const bytes=Uint8Array.from(atob(file.data.slice(file.data.indexOf(",")+1)),s=>s.charCodeAt(0));
 const url=URL.createObjectURL(new Blob([bytes],{type:"application/octet-stream"}));
 const a=document.createElement("a");a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ConversationCenter({data,conversations,run}:{data:View;conversations:ConversationView;run:Run}){
 const [selected,setSelected]=useState("");
 const [attachment,setAttachment]=useState<MessageAttachment>();
 const [error,setError]=useState("");
 const [reading,setReading]=useState(false);
 const [sending,setSending]=useState(false);
 const sequence=useRef(0);
 useEffect(()=>{const key=new URLSearchParams(window.location.search).get("conversation");if(key)setSelected(key)},[]);
 const thread=conversations.find(c=>c.id===selected)??conversations[0];
 const open=(id:string)=>{setSelected(id);setAttachment(undefined);setError("");setReading(false);sequence.current++};
 async function choose(file:File|undefined){
  setAttachment(undefined);setError("");const stamp=++sequence.current;
  if(!file){setReading(false);return;}
  if(!MESSAGE_ATTACHMENT_TYPES.some(x=>x===file.type)||file.size>MESSAGE_ATTACHMENT_MAX){setReading(false);setError("Use a PDF, JPEG, PNG or WebP file up to 300 KB.");return}
  setReading(true);
  try{
   const data=await new Promise<string>((ok,nok)=>{const reader=new FileReader();reader.onload=()=>ok(String(reader.result));reader.onerror=()=>nok(Error("The attachment could not be opened."));reader.readAsDataURL(file)});
   if(stamp===sequence.current)setAttachment({name:file.name,mime:file.type,size:file.size,data});
  }catch(e){if(stamp===sequence.current)setError((e as Error).message)}finally{if(stamp===sequence.current)setReading(false)}
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!thread||sending||reading)return;
  const form=e.currentTarget, f=new FormData(form), detail=String(f.get("detail")??"");
  if(!detail.trim()&&!attachment){setError("Write a message or add an attachment.");return}
  setSending(true);setError("");
  try{if(await run("conversation.send",{context:thread.id,detail,attachmentData:attachment?.data??"",attachmentName:attachment?.name??"",attachmentType:attachment?.mime??""})){form.reset();setAttachment(undefined);sequence.current++}}finally{setSending(false)}
 }
 return <section aria-label="Conversations" className="grid min-w-0 gap-4 lg:grid-cols-[minmax(210px,1fr)_minmax(0,2.4fr)]">
 <aside className="min-w-0 rounded-2xl bg-white p-4 sm:p-5">
  <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-[#214a34]"><Inbox size={18} aria-hidden/> Inbox</div>
  {!conversations.length?<Empty>No conversations yet. They appear after a request or assignment.</Empty>:<><div className="lg:hidden"><Select label="Channel" value={thread?.id} onValueChange={open} options={conversations.map(c=>({value:c.id,label:c.title+" · "+c.person+(c.unread?" ("+c.unread+")":"")}))}/></div>
  <div className="hidden space-y-1 lg:block">{conversations.map(c=><button key={c.id} type="button" className={`flex w-full items-start justify-between gap-2 rounded-xl p-3 text-left ${thread?.id===c.id?"bg-[#e7eee5]":"hover:bg-[#f2f5ef]"}`} aria-current={thread?.id===c.id?"true":undefined} onClick={()=>open(c.id)}><span className="min-w-0"><strong className="block break-words text-sm">{c.title}</strong><small className="text-[#506457]">{c.person}</small></span>{c.unread>0&&<span className="ilms-tag">{c.unread}</span>}</button>)}</div></>}
 </aside>
 <Panel title={thread?.title??"Your messages"} description={thread?.person}>
 {!thread?<Empty>Choose a conversation to see messages.</Empty>:<>
  <div className="ilms-actions">{thread.href&&<Link href={thread.href}>Open related activity <ChevronRight size={15} aria-hidden/></Link>}{thread.unread>0&&<button type="button" className="ilms-secondary" onClick={()=>void run("conversation.read",{context:thread.id})}><CheckCheck size={17} aria-hidden/> Mark as read</button>}</div>
  <div className="ilms-messages" aria-label="Message history">{thread.messages.length===0&&<Empty>No messages yet.</Empty>}{thread.messages.map(m=><div className={`grid max-w-full gap-1 rounded-xl px-3 py-2 sm:max-w-[85%] ${m.from===data.user.id?"justify-self-end bg-[#e2eee3]":"justify-self-start bg-[#f0f4ef]"}`} key={m.id}>
    <small className="text-[#506457]">{m.from===data.user.id?"You":thread.person} · {moment(m.at)}</small>
    {m.text&&<span className="whitespace-pre-wrap break-words text-sm">{m.text}</span>}
    {m.attachment&&<button type="button" className="flex max-w-full items-center gap-2 rounded-lg bg-white p-2 text-left text-sm text-[#20472f]" onClick={()=>m.attachment&&downloadable(m.attachment)}><FileText size={16} aria-hidden className="shrink-0"/><span className="min-w-0 break-all">{m.attachment.name}</span><Download size={15} aria-hidden className="shrink-0"/></button>}
  </div>)}</div>
  {thread.open?<form key={thread.id} onSubmit={submit} className="ilms-form"><label>Message<textarea name="detail" rows={3} maxLength={500} placeholder="Write a message"/></label>
   <div className="flex flex-wrap items-center gap-3"><label className="cursor-pointer rounded-lg bg-[#ecf1e9] px-3 py-2"><span className="flex items-center gap-2"><Paperclip size={16} aria-hidden/> Attach file</span><input type="file" aria-label="Attach a file" className="sr-only" accept={MESSAGE_ATTACHMENT_TYPES.join(",")} onChange={e=>{void choose(e.currentTarget.files?.[0]);e.currentTarget.value=""}}/></label>
   {attachment&&<span className="inline-flex max-w-full items-center gap-1 text-sm"><span className="max-w-56 truncate">{attachment.name}</span><button type="button" className="p-2" aria-label="Remove attachment" onClick={()=>void choose(undefined)}><X size={16}/></button></span>}
   <button className="ilms-primary ml-auto" type="submit" disabled={sending||reading}><Send size={16} aria-hidden/> {sending?"Sending…":"Send message"}</button></div>{error&&<p role="alert" className="ilms-warn">{error}</p>}</form>:<Empty>This conversation is preserved in your history.</Empty>}
 </>}
 </Panel></section>
}
export function AlertCenter({data,run}:{data:View;run:Run}){
 const [filter,setFilter]=useState("all");
 const unread=data.notifications.filter(n=>!n.read).length;
 const list=data.notifications.filter(n=>filter==="all"||!n.read);
 return <Panel title="Activity notifications" description={unread?unread+" unread":"You’re all caught up."}>
 <div className="ilms-actions">{["all","unread"].map(x=><button key={x} type="button" className={filter===x?"ilms-primary":"ilms-secondary"} aria-pressed={filter===x} onClick={()=>setFilter(x)}>{x==="all"?"All updates":"Unread"}</button>)}{unread>0&&<button type="button" className="ilms-secondary" onClick={()=>void run("notifications.read-all",{})}><CheckCheck size={17} aria-hidden/> Mark all as read</button>}</div>
 {!list.length&&<Empty>{filter==="unread"?"No unread updates.":"New alerts will appear here."}</Empty>}
 <div className="ilms-list">{list.map(n=><article className="ilms-entry" key={n.id}><header><div className="flex items-start gap-2">{n.category==="messages"?<MessageSquare className="shrink-0" size={17} aria-hidden/>:<Bell className="shrink-0" size={17} aria-hidden/>}<strong>{n.text}</strong></div><time dateTime={n.at} className="text-xs">{moment(n.at)}</time></header>
 <div className="ilms-actions">{n.link&&<Link href={n.link} onClick={()=>{if(!n.read)void run("read",{id:n.id})}}>View activity <ChevronRight size={16} aria-hidden/></Link>}{!n.read&&<button type="button" className="ilms-secondary" onClick={()=>void run("read",{id:n.id})}>Mark as read</button>}</div>
 </article>)}</div></Panel>;
}
