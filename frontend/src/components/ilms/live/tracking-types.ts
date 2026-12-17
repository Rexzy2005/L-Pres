export type Farm = {id:string;name:string;district:string;may_view_locations:boolean;may_manage_devices:boolean;may_manage_grants:boolean};
export type Animal = {id:string;name:string;kind:"individual"|"group";status:string;unidentified_count:number};
export type Association = {id:string;animal_id:string|null;site_name:string|null;started_at:string;ended_at:string|null};
export type Device = {id:string;farm_id:string;serial:string;status:"pending"|"active"|"suspended"|"revoked";capabilities:string[];stale_after_seconds:number|null;association:Association|null};
export type Point = {cursor:number;id:string;association_id:string;kind:string;at:string;received_at:string;latitude:number|null;longitude:number|null;accuracy_m:number|null;battery:number|null};
export type Zone = {name:string;updated_at?:string;id?:string;version?:number;enabled?:boolean} & (
 {shape?:"circle";latitude:number;longitude:number;radius_m:number}
 | {shape:"polygon";boundary:{type:"Polygon";coordinates:[number,number][][]}}
);
export type Latest = Device & {position:Point|null;battery:number|null;battery_observed_at?:string|null;status_as_of:string;connection:string;freshness:string;last_received_at:string|null;safe_zone:Zone|null;cursor:number};
export type Incident = {id:string;farm_id:string;animal_id:string;kind:string;quantity:number;status:string;observed_at:string;reported_at:string;updated_at:string};
export type Note = {id:number;actor_id:string;action:string;note:string|null;at:string};
export type IncidentDetail = Incident & {timeline:Note[];next_after:number|null};
export type Officer = {officer_id:string;name:string;precise:boolean;assigned:boolean};
export type Page<T> = {items:T[];next_after:string|null};
export type BeforePage<T,C> = {items:T[];next_before:C|null};
export type Signal = {id:number;kind:string;at:string;event_cursor:number};
export type Update = {items:Point[];signals:Signal[];after:number;more:boolean};

export const eventLabels:Record<string,string>={"position":"Position fix","battery":"Battery report","battery-low":"Low battery",
 "gate-entry":"Gate entry","gate-exit":"Gate exit","offline":"Offline","reconnected":"Reconnected","tamper":"Tamper signal",
 "boundary-exit":"Tracker-reported boundary exit","safe-zone-exit":"ILMS safe-zone exit"};
export const statuses:Record<string,string>={reported:"Reported",under_review:"Under review",follow_up:"Follow-up",closed_unresolved:"Closed without recovery",recovered:"Recovered",confirmed_loss:"Confirmed permanent loss",confirmed_theft:"Confirmed theft",withdrawn:"Withdrawn"};
export const actions:Record<string,string>={note:"Add case note",review:"Start review",follow_up:"Refer for follow-up",close_unresolved:"Close without recovery",reopen:"Reopen",recover:"Mark livestock recovered",confirm_loss:"Confirm permanent loss",confirm_theft:"Confirm theft",withdraw:"Withdraw report"};
export const capabilities:Record<string,string>={coordinates:"Positions",battery:"Battery", "site-events":"Site or gate events",connectivity:"Connectivity events",tamper:"Tamper signals",boundary:"Tracker boundary events"};
export const stamp = (value?:string|null) => value ? new Date(value).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"})+" WAT" : "Not reported";
export const endpoint = (part:string) => "/tracking"+part;
export const pathFor = (device:string,path:string) => endpoint("/devices/"+encodeURIComponent(device)+path);
export const farmPath = (farm:string,path:string) => endpoint("/farms/"+encodeURIComponent(farm)+path);
export const errorText = (e:unknown) => e instanceof Error?e.message:"The service could not complete this request.";
