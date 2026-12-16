import { transition, view, type Input, type State, type View } from "./domain";

type Listing = State["listings"][number];
type Exchange = State["exchanges"][number];
type ListingStatus = "Draft" | "Active" | "Paused" | "Closed" | "Exhausted" | "Restricted";
export type TradeListing = Listing & { reserved?:number; details?: {
  type: string; location: string; condition: string; description: string; price?: number;
  status: ListingStatus; weight?: number; readyOn?: string; photo?: string;
  total: number; sold: number; updatedAt: string;
}};
export type TradeRequest = Exchange & { detail?: {
  at: string; updatedAt: string; terms: string; note: string;
  completed?: number; confirmedAmount?: number; recorded?: boolean;
}};

const check = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
const now = () => new Date().toISOString();
const id = () => globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
const required = (v: string | undefined, label: string, maximum = 120) => {
  const result = (v ?? "").trim();
  check(result.length > 0 && result.length <= maximum, "Enter " + label + ".");
  return result;
};
const optional = (v: string | undefined, maximum = 500) => (v ?? "").trim().slice(0, maximum);
const number = (v: string | undefined, label: string, min: number, integer = false) => {
  const n = Number(required(v, label));
  check(Number.isFinite(n) && n >= min && n <= 100_000_000 && (!integer || Number.isInteger(n)), "Enter a valid " + label + ".");
  return n;
};

export function listingDetails(listing: TradeListing) {
  return listing.details ?? {
    type: listing.resource === "Feed" ? "Maize residue" : listing.resource === "Manure" ? "Composted livestock manure" : "Livestock",
    location: listing.id === "manure" ? "Jos South" : listing.id === "feed" ? "Riyom" : "",
    condition: listing.id === "feed" ? "Dried stalks stored under cover" : listing.id === "manure" ? "Composted and stored under cover" : "",
    description: "", price: undefined, weight: undefined, readyOn: undefined, photo: undefined,
    status: (listing.available ? "Active" : "Closed") as ListingStatus, total: listing.quantity, sold: 0, updatedAt: ""
  };
}

export function photoFor(listing: TradeListing) {
  return listing.details?.photo || (listing.id === "feed" ? "/ilms/exchange/maize.jpg" : listing.id === "manure" ? "/ilms/exchange/compost.jpg" : listing.id === "market-goats" ? "/ilms/exchange/goats.jpg" : listing.id === "market-cattle" ? "/ilms/exchange/cattle.jpg" : undefined);
}

export function reservedFor(exchanges: Exchange[], listing: string, except?: string) {
  return exchanges.filter(e => e.listing === listing && e.id !== except && e.state === "Accepted").reduce((total,e) => total + e.quantity, 0);
}

export function tradeView(state:State, actor:string):View {
  const scoped = view(state,actor);
  return {...scoped,listings:state.listings.filter(item=>scoped.listings.some(x=>x.id===item.id)
    || scoped.exchanges.some(x=>x.listing===item.id&&(x.from===actor||x.to===actor)))
    .map(item=>({...item,reserved:reservedFor(state.exchanges,item.id)}))};
}

export function initializeTrade(state: State): State {
  if (!state.listings.some(x => x.id === "market-goats") && state.animals.some(x => x.id === "goats" && x.owner === "farmer")) {
    const mock: TradeListing = {id:"market-goats",owner:"farmer",title:"West African Dwarf goats",resource:"Livestock",animal:"goats",quantity:4,unit:"head",available:true,details:{type:"Goats",location:"Jos South",condition:"Selection by appointment",description:"Four animals from the same herd are available for institutional enquiries.",price:64000,total:4,sold:0,status:"Active",updatedAt:"2026-12-16"}};
    state.listings.push(mock);
  }
  return reconcileTrade(state);
}

export function reconcileTrade(state: State): State {
  const allocated = new Map<string,number>();
  for (const item of state.listings as TradeListing[]) {
    if (item.resource !== "Livestock") continue;
    const animal = state.animals.find(a => a.id === item.animal && a.owner === item.owner && a.state === "active");
    const missing = state.incidents.some(x => x.animal === item.animal && x.state === "Open" && x.reason === "Reported missing");
    const eligible = Math.max(0,(animal ? animal.tag ? 1 : animal.untagged : 0)-(allocated.get(item.animal)??0));
    if (item.available && (missing || eligible < item.quantity)) {
      item.details = {...listingDetails(item), status: missing ? "Restricted" : eligible === 0 ? "Exhausted" : "Active"};
      item.quantity = Math.min(item.quantity, eligible);
      item.available = !missing && item.quantity > 0;
    }
    if (item.available) {
      allocated.set(item.animal,(allocated.get(item.animal)??0)+item.quantity);
      let remaining = item.quantity;
      for (const request of state.exchanges.filter(e => e.listing === item.id && e.state === "Accepted").reverse()) {
        if (request.quantity <= remaining) remaining -= request.quantity;
        else {
          request.state = "Cancelled";
          state.notifications.unshift({id:id(),to:request.from,at:now(),read:false,text:"A livestock reservation was released because the eligible quantity changed."});
        }
      }
    } else if (missing || !eligible) {
      for (const request of state.exchanges.filter(e => e.listing === item.id && e.state === "Accepted")) {
        request.state = "Cancelled";
        state.notifications.unshift({id:id(),to:request.from,at:now(),read:false,text:"A livestock reservation was released because the listing is no longer eligible."});
      }
    }
  }
  return state;
}

export const isExchangeAction = (action:string) => action.startsWith("trade.");

export function exchangeTransition(previous: State, actor: string, action: string, i: Input): State {
  let state = JSON.parse(JSON.stringify(previous)) as State;
  const user = state.users.find(x => x.id === actor && x.enabled);
  if (!user) throw new Error("Account unavailable.");
  const listing = (state.listings as TradeListing[]).find(x => x.id === i.id);
  const request = (state.exchanges as TradeRequest[]).find(x => x.id === i.id && (x.from === actor || x.to === actor));
  const notify = (to:string,text:string) => state.notifications.unshift({id:id(),to,text,at:now(),read:false});
  const refresh = (l:TradeListing) => { l.details = {...listingDetails(l), updatedAt:now()}; return l.details; };

  switch (action) {
    case "trade.save": {
      const resource = i.resource;
      if (resource !== "Feed" && resource !== "Manure" && resource !== "Livestock") throw new Error("Choose a valid category.");
      check((resource === "Feed" && user.role === "crop") || ((resource === "Manure" || resource === "Livestock") && user.role === "farmer"), "You cannot publish this category.");
      check(!i.id || (listing?.owner === actor && listing.resource === resource), "Listing unavailable.");
      check(!listing || !["Closed","Exhausted"].includes(listingDetails(listing).status), "Create a new listing instead.");
      const animal = resource === "Livestock" ? state.animals.find(x => x.id === i.animal && x.owner === actor && x.state === "active") : undefined;
      const quantity = number(i.quantity, "quantity", 0.01, resource === "Livestock");
      if (resource === "Livestock") {
        check(animal && (!listing || listing.animal === animal.id), "Select eligible livestock from your inventory.");
        check(!state.incidents.some(x => x.animal === animal?.id && x.state === "Open" && x.reason === "Reported missing"), "This livestock is reported missing.");
        const eligible = animal?.tag ? 1 : animal?.untagged ?? 0;
        const overlapping = (state.listings as TradeListing[]).filter(x => x.id !== listing?.id && x.animal === animal?.id && ["Active","Paused","Restricted"].includes(listingDetails(x).status)).reduce((total, x) => total + x.quantity, 0);
        check(quantity <= eligible - overlapping, "The quantity exceeds eligible livestock not offered elsewhere.");
      }
      const reserved = listing ? reservedFor(state.exchanges, listing.id) : 0;
      check(quantity >= reserved, "The quantity cannot be less than current reservations.");
      const prev = listing && listingDetails(listing);
      const status = i.status === "Draft" ? "Draft" : i.status === "Paused" ? "Paused" : "Active";
      check(status !== "Draft" || reserved === 0, "Active reservations cannot be moved to a draft.");
      const price = i.price ? number(i.price,"price",0) : undefined;
      const newListing:TradeListing = {
        id:listing?.id ?? id(), owner:actor, resource, title:required(i.title,"a listing title"), animal:animal?.id ?? "", quantity,
        unit:resource === "Livestock" ? "head" : required(i.unit,"a measurement unit",24), available:status === "Active",
        details:{type:animal?.species ?? required(i.type,"the resource type"),location:required(i.location,"a general location"),
          condition:resource === "Livestock" ? optional(i.condition,200) : required(i.condition,"condition, storage or processing details",200),
          description:optional(i.description), price,status,weight:i.weight ? number(i.weight,"weight in kg",0.01) : undefined,
          readyOn:i.readyOn && /^\d{4}-\d{2}-\d{2}$/.test(i.readyOn) ? i.readyOn : undefined,
          photo:i.removePhoto === "yes" ? undefined : i.photo?.match(/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i) && i.photo.length < 2400000 ? i.photo : prev?.photo,
          total:quantity+(prev?.sold??0),sold:prev?.sold??0,updatedAt:now()}
      };
      if (listing) Object.assign(listing,newListing); else state.listings.unshift(newListing);
      break;
    }
    case "trade.status": {
      if (!listing || !(listing.owner === actor || (["supervisor","value"].includes(user.role) && i.status === "Closed"))) throw new Error("Listing unavailable.");
      if (i.status !== "Paused" && i.status !== "Closed") throw new Error("Choose a valid status.");
      check(!["Closed","Exhausted"].includes(listingDetails(listing).status), "This listing is already closed.");
      if (i.status === "Closed") {
        check(reservedFor(state.exchanges,listing.id) === 0, "Resolve accepted requests before closing this listing.");
        for (const request of state.exchanges.filter(x => x.listing === listing.id && x.state === "Requested")) {
          request.state = "Cancelled"; notify(request.from,"The listing for " + listing.title + " was closed.");
        }
      }
      refresh(listing).status = i.status;
      listing.available = false;
      break;
    }
    case "trade.request": {
      if (!listing || !listing.available) throw new Error("That listing is no longer accepting requests.");
      const wanted = number(i.quantity,"requested quantity",0.01,listing.resource === "Livestock");
      check(wanted <= listing.quantity - reservedFor(state.exchanges,listing.id), "That quantity is no longer available.");
      state = transition(state, actor, "request",{id:listing.id,quantity:String(wanted)});
      const q = state.exchanges[0] as TradeRequest;
      q.detail = {at:now(),updatedAt:now(),terms:optional(i.terms),note:optional(i.note)};
      break;
    }
    case "trade.requestStatus": {
      if (!request) throw new Error("Request unavailable.");
      const l = (state.listings as TradeListing[]).find(x => x.id === request.listing);
      if (!l) throw new Error("Listing unavailable.");
      const next = i.state;
      if (next === "Cancelled") check(request.from === actor && (request.state === "Requested" || request.state === "Accepted"), "Only the requester can cancel an open request.");
      if (next === "Accepted" || next === "Declined") {
        check(request.to === actor && request.state === "Requested", "Only the listing owner can review a pending request.");
        if (next === "Accepted") check(l.available && l.quantity - reservedFor(state.exchanges,l.id) >= request.quantity, "Not enough unreserved quantity.");
      }
      if (next === "Completed") {
        check(request.to === actor && request.state === "Accepted", "Only the listing owner can confirm an accepted request.");
        const details = refresh(l);
        const completed = number(i.quantity,"completed quantity",0.01,l.resource === "Livestock");
        check(completed <= l.quantity - reservedFor(state.exchanges,l.id,request.id), "The quantity exceeds currently available stock.");
        const amount = i.amount ? number(i.amount,"total amount",0) : 0;
        const paid = i.paid ? number(i.paid,"received amount",0) : amount;
        check(paid <= amount, "Received amount cannot exceed the agreed total.");
        request.detail = {...request.detail, at:request.detail?.at??now(),updatedAt:now(),terms:request.detail?.terms??"",note:request.detail?.note??"",completed,confirmedAmount:amount};
        if (l.resource === "Livestock") {
          check(l.available && !state.incidents.some(x => x.animal === l.animal && x.reason === "Reported missing" && x.state === "Open"), "Livestock availability is restricted.");
          const soldAnimal = l.animal;
          const sale = transition(state, actor,"record",{animal:soldAnimal,kind:"Sale",quantity:String(completed),amount:String(paid),note:"Institutional market sale " + request.id + ". Agreed ₦" + amount + "; received ₦" + paid + "; outstanding ₦" + (amount-paid) + "."});
          const saleRecord = sale.records[0];
          state.animals = sale.animals; state.records = sale.records;
          const after = state.animals.find(x => x.id === soldAnimal);
          if (after?.state === "sold") state.devices = state.devices.filter(x => x.animal !== soldAnimal);
          if (saleRecord?.kind !== "Sale") throw new Error("The sale could not be recorded.");
        }
        l.quantity -= completed;
        l.available = l.available && l.quantity > 0;
        details.sold += completed;
        if (l.quantity <= 0) details.status = "Exhausted";
      } else if (next !== "Accepted" && next !== "Declined" && next !== "Cancelled") throw new Error("Choose a valid status.");
      request.state = next;
      if (request.detail) request.detail.updatedAt = now();
      notify(request.from === actor ? request.to : request.from,"Request for " + l.title + ": " + next.toLowerCase() + ".");
      break;
    }
    case "trade.record": {
      if (!request || request.state !== "Completed" || !request.detail || request.detail.recorded) throw new Error("This completion cannot be recorded twice.");
      const l = (state.listings as TradeListing[]).find(x => x.id === request.listing);
      if (!l) throw new Error("Listing unavailable.");
      const amount = i.amount ? number(i.amount, "amount paid or received",0) : 0;
      if (l.resource === "Feed" && request.from === actor && user.role === "farmer") {
        const kg = l.unit.toLowerCase() === "kg" ? request.detail.completed! : number(i.kg,"feed weight in kg",0.01);
        request.detail.recorded = true;
        state = transition(state,actor,"record",{kind:"Feed purchase",quantity:String(kg),amount:String(amount),note:"Feed exchange " + request.id});
      } else if (l.resource === "Manure" && request.to === actor && user.role === "farmer") {
        check(amount > 0,"Enter the amount received.");
        request.detail.recorded = true;
        state = transition(state,actor,"record",{kind:"Income",amount:String(amount),note:"Manure exchange " + request.id});
      } else throw new Error("No farm record is applicable.");
      break;
    }
    case "trade.message": {
      if (!request) throw new Error("Only participants may access a request conversation.");
      return transition(state,actor,"message",{to:request.from===actor?request.to:request.from,detail:"[Exchange " + request.id + "] " + required(i.detail,"a message",438)});
    }
    default: throw new Error("Unknown exchange operation.");
  }
  state.audit.unshift({id:id(),actor,event:action,at:now()});
  return reconcileTrade(state);
}
