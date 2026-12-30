"use client";

import { useEffect,useId,useRef,useState,type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import "./select.css";

export type SelectOption={value:string;label:string;disabled?:boolean};
type Props={label?:string;ariaLabel?:string;id?:string;name?:string;placeholder?:string;options:readonly SelectOption[];value?:string;defaultValue?:string;onValueChange?:(value:string)=>void;required?:boolean;disabled?:boolean;className?:string};

export function Select({label,ariaLabel,id,name,placeholder="Choose an option",options,value,defaultValue="",onValueChange,required,disabled,className}:Props){
 const uid=useId(), element=id??"select-"+uid;
 const wrapper=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null), menu=useRef<HTMLUListElement>(null);
 const [internal,setInternal]=useState(defaultValue), [open,setOpen]=useState(false), [active,setActive]=useState(-1), [invalid,setInvalid]=useState(false);
 const [position,setPosition]=useState({left:0,top:0,width:0,maxHeight:240,above:false});
 const found=options.find(o=>o.value===(value??internal));
 const selected=found?.value??"";
 const enabled=(from:number,direction:number)=>{
   for(let n=1;n<=options.length;n++){const index=(from+n*direction+options.length*2)%options.length;if(!options[index].disabled)return index;}
   return -1;
 };
 const close=()=>setOpen(false);
 function choose(next:string){if(disabled||options.find(o=>o.value===next)?.disabled)return;setInternal(next);setInvalid(false);onValueChange?.(next);close();trigger.current?.focus();}
 function show(direction=1){if(disabled||options.every(o=>o.disabled))return;const index=options.findIndex(o=>o.value===selected&&!o.disabled);setActive(index>=0?index:enabled(direction===1?-1:0,direction));updatePosition();setOpen(true);}
 function updatePosition(){const rect=trigger.current?.getBoundingClientRect();if(!rect)return;
   const below=innerHeight-rect.bottom-12,spaceAbove=rect.top-12,above=below<180&&spaceAbove>below;
   setPosition({left:Math.max(8,rect.left),top:above?rect.top-6:rect.bottom+6,width:Math.min(rect.width,innerWidth-16),maxHeight:Math.max(60,Math.min(264,above?spaceAbove:below)),above});
 }
 function keydown(e:KeyboardEvent<HTMLButtonElement>){
   if(e.key==="Escape"&&open){e.preventDefault();e.stopPropagation();close();return;}
   if(e.key==="Tab"){close();return;}
   if(["ArrowDown","ArrowUp","Home","End"].includes(e.key)){
     e.preventDefault();if(e.key==="Home"||e.key==="End"){if(!open)show();setActive(enabled(e.key==="Home"?-1:0,e.key==="Home"?1:-1));}
     else if(open){const direction=e.key==="ArrowDown"?1:-1;setActive(enabled(active>=0?active:direction===1?-1:0,direction));}else show(e.key==="ArrowDown"?1:-1);return;
   }
   if(e.key==="Enter"||e.key===" "){e.preventDefault();if(open&&options[active]&&!options[active].disabled)choose(options[active].value);else if(!open)show();return;}
   if(e.key.length===1&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
     for(let step=1;step<=options.length;step++){const index=(Math.max(-1,active)+step)%options.length,o=options[index];if(!o.disabled&&o.label.toLocaleLowerCase().startsWith(e.key.toLocaleLowerCase())){e.preventDefault();if(!open)show();setActive(index);break;}}
   }
 }
 useEffect(()=>{
   if(!open)return;
   const outside=(event:PointerEvent)=>{const target=event.target as Node|null;if(target&&!wrapper.current?.contains(target)&&!menu.current?.contains(target))setOpen(false)};
   document.addEventListener("pointerdown",outside);window.addEventListener("resize",updatePosition);window.addEventListener("scroll",updatePosition,true);
   return()=>{document.removeEventListener("pointerdown",outside);window.removeEventListener("resize",updatePosition);window.removeEventListener("scroll",updatePosition,true);};
 },[open]);
 useEffect(()=>{
   if(!open||active<0)return;
   const list=menu.current, option=list?.children[active] as HTMLElement|undefined;if(!list||!option)return;
   if(option.offsetTop<list.scrollTop)list.scrollTop=option.offsetTop;
   else if(option.offsetTop+option.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=option.offsetTop+option.offsetHeight-list.clientHeight;
 },[open,active]);
 useEffect(()=>{
   const form=wrapper.current?.closest("form");if(!form)return;
   const reset=()=>{setInternal(defaultValue);setInvalid(false);setOpen(false);};form.addEventListener("reset",reset);return()=>form.removeEventListener("reset",reset);
 },[defaultValue]);
 return <div ref={wrapper} className={"ilms-select"+(className?" "+className:"")}>
  {label&&<label id={element+"-label"} htmlFor={element} className="ilms-select-label">{label}{required&&<span aria-hidden className="ilms-select-required"> *</span>}</label>}
  <button ref={trigger} id={element} type="button" role="combobox" className="ilms-select-trigger" aria-label={label?undefined:ariaLabel??placeholder} aria-labelledby={label?element+"-label":undefined} aria-expanded={open} aria-controls={element+"-options"} aria-haspopup="listbox" aria-required={required||undefined} aria-invalid={invalid||undefined} aria-activedescendant={open&&active>=0?element+"-option-"+active:undefined} disabled={disabled||!options.some(option=>!option.disabled)} onClick={()=>open?close():show()} onKeyDown={keydown} onBlur={e=>{if(!menu.current?.contains(e.relatedTarget))close();}}>
   <span className={!found?"ilms-select-placeholder":undefined}>{found?.label??placeholder}</span><ChevronDown size={17} aria-hidden />
  </button>
  {name&&<select className="ilms-select-native" aria-hidden="true" tabIndex={-1} name={name} value={selected} disabled={disabled} required={required} onChange={e=>choose(e.currentTarget.value)} onInvalid={e=>{e.preventDefault();setInvalid(true);trigger.current?.focus();}}>
   {!options.some(o=>o.value==="")&&<option value="">{placeholder}</option>}{options.map(o=><option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
  </select>}
  {invalid&&<span className="ilms-select-error" role="alert">Choose an option to continue.</span>}
  {open&&createPortal(<ul ref={menu} id={element+"-options"} role="listbox" aria-label={label??ariaLabel??placeholder} className="ilms-select-options" style={{left:position.left,top:position.top,width:position.width,maxHeight:position.maxHeight,transform:position.above?"translateY(-100%)":undefined}}>
   {options.map((o,index)=><li id={element+"-option-"+index} key={o.value} role="option" aria-selected={o.value===selected} aria-disabled={o.disabled||undefined} data-active={index===active||undefined} onPointerMove={()=>{if(!o.disabled)setActive(index)}} onPointerDown={e=>e.preventDefault()} onClick={()=>{if(!o.disabled)choose(o.value)}}><span>{o.label}</span>{o.value===selected&&<Check size={17} aria-hidden/>}</li>)}
  </ul>,document.body)}
 </div>;
}
