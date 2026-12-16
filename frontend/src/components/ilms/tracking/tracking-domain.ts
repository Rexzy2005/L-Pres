export type TrackingPoint = {
  at: string;
  x?: number;
  y?: number;
  latitude?: number;
  longitude?: number;
  receivedAt?: string;
  id?: string;
};

export type TrackingDevice = {
  id: string;
  owner: string;
  animal: string;
  serial: string;
  points: TrackingPoint[];
  capabilities?: { coordinates: boolean; battery: boolean; siteEvents: boolean };
  connection?: "reporting" | "offline" | "unknown";
  battery?: number;
  detachedAt?: string;
};

export type TrackingIncident = {
  id: string;
  owner: string;
  animal: string;
  reason: string;
  state: "Open" | "Recovered";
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
};

const defaults = { incidentNotifications: true, deviceNotifications: true };

export function isReportedMissing(data: Pick<TrackingState, "incidents">, animalId: string) {
  return data.incidents.some(x => x.animal === animalId && x.state === "Open" &&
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
    .map(x => ({...x, points: x.points.filter(isValidLocation)}));
  const trackingAnimals = data.animals.filter(x => owned(x.owner) || overseen(x.owner) ||
    (user?.role === "extension" && data.assignments[x.owner] === actor && incidents.some(y => y.animal === x.id)));
  return { devices, incidents, trackingAnimals, trackingPreferences: data.trackingPreferences?.[actor] ?? defaults };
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

export const trackingActions = ["pair", "detach-tracker", "reassign-tracker", "missing", "recover", "tracking-preferences"] as const;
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
    data.incidents.unshift({id:id(), owner:actor, animal:animal.id, reason:kind === "suspected-theft" ? "Suspected theft" : "Reported missing", kind,
      at:now(), state:"Open", quantity, details});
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
  if (action === "recover") {
    const scope = user.role === "security" ? data.trackingScopes?.[actor] : undefined;
    const incident = data.incidents.find(x => x.id === input.id && x.state === "Open" &&
      ((farmer && x.owner === actor) || scope?.ownerIds.includes(x.owner)));
    if (!incident) throw new Error("This incident is not available to your account.");
    incident.state = "Recovered";
    incident.resolvedAt = now();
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
      capabilities: {coordinates: true, battery: false, siteEvents: false},
      points: [
        {id:"fixture-point-a", at:new Date(time-15*60_000).toISOString(), latitude:9.8263, longitude:8.9011},
        {id:"fixture-point-b", at:new Date(time-10*60_000).toISOString(), latitude:9.8266, longitude:8.9014},
        {id:"fixture-point-c", at:new Date(time-5*60_000).toISOString(), latitude:9.8269, longitude:8.9018},
        {id:"fixture-point-d", at, latitude:9.8272, longitude:8.9021}
      ]
    }]
  };
}
