export type TrackingPoint = {
  at: string;
  x?: number;
  y?: number;
  latitude?: number;
  longitude?: number;
  receivedAt?: string;
  id?: string;
};

export type TrackingEventKind = "gate-entry" | "gate-exit" | "boundary-exit" | "battery-low" | "offline" | "reconnected" | "tamper";
export type TrackingEvent = {id:string; kind:TrackingEventKind; at:string};
export type TrackingBoundary = {id:string; owner:string; device:string; name:string; latitude:number; longitude:number; metres:number; enabled:boolean};
export type IncidentOutcome = "recovered" | "not-recovered" | "referred" | "duplicate";
export type IncidentUpdate = {id:string; at:string; role:"Farmer"|"Security officer"|"Extension worker"; kind:"reported"|"update"|"resolved"|"reopened"; text:string};
export type TrackingDevice = {
  id: string;
  owner: string;
  animal: string;
  serial: string;
  points: TrackingPoint[];
  capabilities?: { coordinates: boolean; battery: boolean; siteEvents: boolean; boundary?:boolean; connectivityEvents?:boolean; tamper?:boolean };
  events?:TrackingEvent[];
  connection?: "reporting" | "offline" | "unknown";
  battery?: number;
  detachedAt?: string;
};

export type TrackingIncident = {
  id: string;
  owner: string;
  animal: string;
  reason: string;
  state: "Open" | "Recovered" | "Closed";
  observedAt?:string;
  outcome?:IncidentOutcome;
  timeline?:IncidentUpdate[];
  at: string;
  kind?: "missing" | "suspected-theft" | "boundary" | "device";
  quantity?: number;
  details?: string;
  resolvedAt?: string;
};

export type TrackingAnimal = {
  id: string;
  owner: string;
  name: string;
  tag: string;
  untagged: number;
  state: string;
};

export type TrackingPreferences = { incidentNotifications: boolean; deviceNotifications: boolean };

export type TrackingState = {
  users: {id: string; role: string; enabled: boolean}[];
  devices: TrackingDevice[];
  incidents: TrackingIncident[];
  animals: TrackingAnimal[];
  listings: {resource: string; animal: string; available: boolean}[];
  assignments: Record<string, string>;
  trackingScopes?: Record<string, { ownerIds: string[]; canSeePrecise: boolean }>;
  trackingPreferences?: Record<string, TrackingPreferences>;
  trackingBoundaries?: TrackingBoundary[];
};

export const trackingEventLabels: Record<TrackingEventKind,string> = {
 "gate-entry":"Gate entry", "gate-exit":"Gate exit", "boundary-exit":"Safe-zone exit", "battery-low":"Low battery",
 offline:"Device offline", reconnected:"Device reconnected", tamper:"Tamper signal"
};
export const incidentOutcomeLabels: Record<IncidentOutcome,string> = {
 recovered:"Livestock found", "not-recovered":"Closed without recovery", referred:"Referred for follow-up", duplicate:"Duplicate or entered in error"
};
export function isInsideBoundary(point:{latitude:number;longitude:number}, boundary:TrackingBoundary){
 const radians=(n:number)=>n*Math.PI/180;
 const dl=radians(point.latitude-boundary.latitude);
 const dg=radians(point.longitude-boundary.longitude);
 const a=Math.sin(dl/2)**2+Math.cos(radians(boundary.latitude))*Math.cos(radians(point.latitude))*Math.sin(dg/2)**2;
 return 2*6371008.8*Math.asin(Math.min(1,Math.sqrt(a)))<=boundary.metres;
}
export function supportedTrackingEvents(device:TrackingDevice){
 const c=device.capabilities;
 return (device.events??[]).filter(e=>Number.isFinite(Date.parse(e.at))&&(
 (e.kind==="gate-entry"||e.kind==="gate-exit")&&c?.siteEvents
 ||e.kind==="boundary-exit"&&c?.coordinates&&c?.boundary
 ||e.kind==="battery-low"&&c?.battery
 ||(e.kind==="offline"||e.kind==="reconnected")&&c?.connectivityEvents
 ||e.kind==="tamper"&&c?.tamper));
}
const defaults = { incidentNotifications: true, deviceNotifications: true };

export function isReportedMissing(data: Pick<TrackingState, "incidents">, animalId: string) {
  return data.incidents.some(x => x.animal === animalId && (x.state === "Open" || x.state === "Closed" && x.outcome !== "duplicate") &&
    (x.kind === "missing" || x.kind === "suspected-theft" || x.reason === "Reported missing"));
}

export function scopeTracking<T extends TrackingState>(data: T, actor: string) {
  const user = data.users.find(x => x.id === actor && x.enabled);
  const scope = user?.role === "security" ? data.trackingScopes?.[actor] : undefined;
  const owned = (owner: string) => !!user && user.role === "farmer" && owner === actor;
  const overseen = (owner: string) => scope?.ownerIds.includes(owner) === true;
  const incidents = data.incidents.filter(x => owned(x.owner) || overseen(x.owner) ||
    (user?.role === "extension" && data.assignments[x.owner] === actor));
  const devices = data.devices.filter(x => owned(x.owner) || (overseen(x.owner) && scope?.canSeePrecise))
    .map(x => ({...x, points: x.points.filter(isValidLocation), events:supportedTrackingEvents(x)}));
  const trackingAnimals = data.animals.filter(x => owned(x.owner) || overseen(x.owner) ||
    (user?.role === "extension" && data.assignments[x.owner] === actor && incidents.some(y => y.animal === x.id)));
  const visibleBoundaries=(data.trackingBoundaries??[]).filter(x=>devices.some(d=>d.id===x.device&&d.owner===x.owner));
  return { devices, incidents, trackingAnimals, trackingBoundaries:visibleBoundaries, trackingPreferences: data.trackingPreferences?.[actor] ?? defaults };
}

export function isValidLocation(point: TrackingPoint): point is TrackingPoint & {latitude: number; longitude: number} {
  const { latitude, longitude, at } = point;
  return typeof latitude === "number" && Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    typeof longitude === "number" && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180 &&
    typeof at === "string" && Number.isFinite(Date.parse(at));
}

export function locationHistory(points: TrackingPoint[]) {
  const sorted = points.filter(isValidLocation).sort((a,b) => Date.parse(b.at) - Date.parse(a.at));
  const seen = new Set<string>();
  return sorted.filter(point => {
    const key = point.id ?? [point.at, point.latitude, point.longitude].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const trackingActions = ["pair", "detach-tracker", "reassign-tracker", "missing", "recover", "incident-update", "incident-reopen", "boundary-save", "boundary-remove", "tracking-preferences"] as const;
export type TrackingAction = (typeof trackingActions)[number];

export function isTrackingAction(action: string): action is TrackingAction {
  return trackingActions.some(x => x === action);
}

type Context = { actor: string; action: TrackingAction; input: Record<string,string>; now: () => string; id: () => string; notify: (to:string, text:string)=>void };

// Temporary provisioning allocations. A public serial cannot claim a device. Replace
// this adapter with authenticated provisioning; these fictional codes are not credentials.
const allocations = [{ owner: "farmer", activation: "IL-2184", serial: "IL-TK-2184" }];
const isMissingType = (reason: string) => reason === "suspected-theft" ? "suspected-theft" : "missing";

export function applyTracking(data: TrackingState, context: Context) {
  const { actor, action, input, now, id, notify } = context;
  const user = data.users.find(x => x.id === actor && x.enabled);
  if (!user) throw new Error("This account cannot access tracking.");
  const farmer = user.role === "farmer";
  const findAnimal = () => {
    const result = data.animals.find(x => x.id === input.animal && x.owner === actor && x.state === "active");
    if (!farmer || !result) throw new Error("Choose an active animal or group from your farm.");
    return result;
  };
  if (action === "pair" || action === "reassign-tracker") {
    const animal = findAnimal();
    if (!animal.tag) throw new Error("A tracker needs an individually tagged animal.");
    if (data.devices.some(x => x.animal === animal.id && !x.detachedAt)) throw new Error("This animal already has a tracker.");
    if (action === "reassign-tracker") {
      const previous = data.devices.find(x=>x.id===input.id && x.owner === actor && !x.detachedAt);
      if (!previous) throw new Error("Choose an active tracker from your farm.");
      previous.detachedAt = now();
      data.devices.push({id:id(), owner:actor, animal:animal.id, serial:previous.serial, points:[], capabilities:previous.capabilities, connection:"unknown"});
      return;
    }
    const activation = (input.activation ?? "").trim().toUpperCase();
    const approved = allocations.find(x => x.activation === activation && x.owner === actor);
    if (!approved || data.devices.some(x => x.serial === approved.serial)) throw new Error("This activation code is unavailable for your account.");
    data.devices.push({
      id: id(), owner: actor, animal: animal.id, serial: approved.serial, points: [],
      capabilities: {coordinates: true, battery: false, siteEvents: false}, connection: "unknown"
    });
    return;
  }
  if (action === "detach-tracker") {
    const device = data.devices.find(x => x.id === input.id && x.owner === actor && !x.detachedAt);
    if (!farmer || !device) throw new Error("This device association cannot be removed by your account.");
    device.detachedAt = now();
    return;
  }
  if (action==="boundary-save"||action==="boundary-remove"){
    const device=data.devices.find(d=>d.id===input.id&&d.owner===actor&&!d.detachedAt);
    if(!farmer||!device?.capabilities?.boundary||!device.capabilities.coordinates)throw new Error("Choose one of your active trackers with safe-zone support.");
    const boundaries=(data.trackingBoundaries??=[]);
    const index=boundaries.findIndex(b=>b.device===device.id&&b.owner===actor);
    if(action==="boundary-remove"){
      if(index<0)throw new Error("This tracker has no configured safe zone.");
      boundaries.splice(index,1);
      return;
    }
    const name=(input.name??"").trim();
    const lat=Number(input.latitude),lng=Number(input.longitude),metres=Number(input.metres);
    if(!name||name.length>60)throw new Error("Enter a safe-zone name of 60 characters or fewer.");
    if(!input.latitude?.trim()||!input.longitude?.trim()||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)throw new Error("Enter valid centre coordinates.");
    if(!Number.isInteger(metres)||metres<25||metres>5000)throw new Error("Enter a radius from 25 to 5,000 metres.");
    const saved={id:index>=0?boundaries[index].id:id(),owner:actor,device:device.id,name,latitude:lat,longitude:lng,metres,enabled:input.enabled==="true"};
    if(index>=0)boundaries[index]=saved;
    else boundaries.push(saved);
    return;
  }
  if (action === "missing") {
    const animal = findAnimal();
    if (isReportedMissing(data, animal.id)) throw new Error("This animal or group already has an open incident.");
    const kind = isMissingType(input.kind);
    const quantity = animal.tag ? 1 : Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > (animal.tag ? 1 : animal.untagged)) {
      throw new Error("Enter a whole number no greater than the number in this group.");
    }
    const details = (input.details ?? "").trim();
    if (!details || details.length > 500) throw new Error("Add last known details in 500 characters or fewer.");
    const logged=now(), observed=input.observedAt?new Date(input.observedAt):null;
    if(observed&&(!Number.isFinite(observed.valueOf())||observed.valueOf()>Date.parse(logged)))throw new Error("Enter a valid incident time that is not in the future.");
    data.incidents.unshift({id:id(), owner:actor, animal:animal.id, reason:kind === "suspected-theft" ? "Suspected theft" : "Reported missing", kind,
      at:logged, observedAt:observed?.toISOString(), state:"Open", quantity, details, timeline:[{id:id(),at:logged,role:"Farmer",kind:"reported",text:"Incident reported."}]});
    data.listings.forEach(x=>{ if (x.resource === "Livestock" && x.animal === animal.id) x.available = false; });
    Object.entries(data.trackingScopes ?? {}).forEach(([recipient, permission]) => {
      if (permission.ownerIds.includes(actor) && data.users.some(x=>x.id===recipient && x.enabled && x.role==="security")) {
        notify(recipient, "A livestock security incident is awaiting review.");
      }
    });
    const worker = data.assignments[actor];
    if (worker) notify(worker, "An assigned farm reported missing livestock.");
    return;
  }
  if (action === "recover" || action === "incident-update" || action === "incident-reopen") {
    const scope = user.role === "security" ? data.trackingScopes?.[actor] : undefined;
    const incident = data.incidents.find(x => x.id === input.id && (action==="incident-reopen"?x.state==="Closed"&&x.outcome!=="duplicate":x.state==="Open") &&
      ((farmer && x.owner === actor) || scope?.ownerIds.includes(x.owner) || action==="incident-update"&&user.role==="extension"&&data.assignments[x.owner]===actor));
    if (!incident) throw new Error("This incident is not available to your account.");
    const role=farmer?"Farmer":user.role==="security"?"Security officer":"Extension worker";
    const comment=(input.note??"").trim(), at=now();
    if(comment.length>500||(action==="incident-update"||action==="incident-reopen")&&!comment)throw new Error("Enter an update of 500 characters or fewer.");
    if(action==="incident-reopen"){
      incident.state="Open";
      incident.resolvedAt=undefined;
      incident.outcome=undefined;
      (incident.timeline??=[]).push({id:id(),at,role,kind:"reopened",text:comment});
      if(actor!==incident.owner&&(data.trackingPreferences?.[incident.owner]??defaults).incidentNotifications)notify(incident.owner,"A livestock security incident was reopened.");
      return;
    }
    if(action==="incident-update"){
      (incident.timeline??=[]).push({id:id(),at,role,kind:"update",text:comment});
      if(actor!==incident.owner&&(data.trackingPreferences?.[incident.owner]??defaults).incidentNotifications)notify(incident.owner,"A livestock security incident has an update.");
      return;
    }
    const outcome=(input.outcome||"recovered") as IncidentOutcome;
    if(!Object.prototype.hasOwnProperty.call(incidentOutcomeLabels,outcome))throw new Error("Choose a valid outcome.");
    if(outcome!=="recovered"&&!comment)throw new Error("Explain why this incident is being closed.");
    incident.state = outcome==="recovered"?"Recovered":"Closed";
    incident.outcome=outcome;
    incident.resolvedAt = at;
    (incident.timeline??=[]).push({id:id(),at,role,kind:"resolved",text:incidentOutcomeLabels[outcome]+(comment?": "+comment:".")});
    if (actor !== incident.owner && (data.trackingPreferences?.[incident.owner] ?? defaults).incidentNotifications) {
      notify(incident.owner, "A livestock security incident has been resolved.");
    }
    return;
  }
  if (!farmer) throw new Error("Tracking preferences are managed by the livestock owner.");
  (data.trackingPreferences ??= {})[actor] = {
    incidentNotifications: input.incidentNotifications === "true",
    deviceNotifications: input.deviceNotifications === "true"
  };
}

export function initialTracking(at: string) {
  const time = Date.parse(at);
  return {
    trackingScopes: { security: { ownerIds: ["farmer"], canSeePrecise: true } },
    devices: [{
      id: "gps", animal: "cow", owner: "farmer", serial: "IL-TK-024", connection: "offline" as const,
      capabilities: {coordinates: true, battery: false, siteEvents: false, boundary:true, connectivityEvents:true},
      events: [{id:"fixture-offline", kind:"offline" as const, at}],
      points: [
        {id:"fixture-point-a", at:new Date(time-15*60_000).toISOString(), latitude:9.8263, longitude:8.9011},
        {id:"fixture-point-b", at:new Date(time-10*60_000).toISOString(), latitude:9.8266, longitude:8.9014},
        {id:"fixture-point-c", at:new Date(time-5*60_000).toISOString(), latitude:9.8269, longitude:8.9018},
        {id:"fixture-point-d", at, latitude:9.8272, longitude:8.9021}
      ]
    }]
  };
}
