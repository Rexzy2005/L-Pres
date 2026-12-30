"use client";

import { type ReactNode } from "react";

export const card="min-w-0 rounded-2xl bg-white p-4 shadow-sm sm:p-6";
export const field="min-h-11 w-full min-w-0 rounded-lg bg-[#e8efe9] px-3 py-2 text-sm text-[#172f22] placeholder:text-[#718279] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900";
export const action="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#236146] px-4 py-2 text-sm font-semibold text-white hover:bg-[#194935] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236146] disabled:opacity-50";
export const secondary="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#e8efe9] px-3 py-2 text-sm font-semibold text-[#24563f] hover:bg-[#dceade] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236146] disabled:opacity-50";
export const dismiss="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#fff5f5] px-3 py-2 text-sm font-semibold text-[#8a262b] disabled:opacity-50";
export const grid="grid min-w-0 gap-3 sm:grid-cols-2";
export function Field({label,children}:{label:string;children:ReactNode}){
 return <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-[#244534]">{label}{children}</label>;
}
export function Empty({children}:{children:ReactNode}){return <p className="rounded-xl bg-[#f0f5f1] px-4 py-3 text-sm text-[#486057]">{children}</p>}
export function Header({title,detail}:{title:string;detail?:string}){return <header className="mb-4"><h2 className="text-lg font-semibold text-[#183929]">{title}</h2>{detail&&<p className="mt-1 text-sm leading-6 text-[#4c6157]">{detail}</p>}</header>}
export function Failure({text}:{text:string}){return text?<p role="alert" className="rounded-lg bg-[#fff3f3] p-3 text-sm text-[#7e292e]">{text}</p>:null}
