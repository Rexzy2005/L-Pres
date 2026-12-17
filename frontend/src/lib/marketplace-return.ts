import { ilmsEntry, type IlmsSession } from "./ilms-auth";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function listingReturn(search: string) {
  const id = new URLSearchParams(search).get("marketListing");
  return id && UUID.test(id) ? id.toLowerCase() : null;
}

export function listingAuthPath(path: "/login" | "/register" | "/onboarding" | "/invite", listing: string | null) {
  return listing && UUID.test(listing) ? path + "?marketListing=" + listing.toLowerCase() : path;
}

export function afterListingAuth(session: IlmsSession, listing: string | null) {
  if (!listing || !UUID.test(listing)) return ilmsEntry(session);
  return session.onboardingComplete
    ? "/marketplace/" + listing.toLowerCase() + "?request=1"
    : listingAuthPath("/onboarding", listing);
}
