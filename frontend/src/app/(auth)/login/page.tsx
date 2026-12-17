"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { afterListingAuth, listingAuthPath, listingReturn } from "@/lib/marketplace-return";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, linkClass, useRedirectSignedIn } from "../auth-fields";

export default function LoginPage() {
  const router = useRedirectSignedIn();
  const returnListing = listingReturn(useSearchParams().toString());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      const session = await ilmsRouteAuth.login({ phone: String(form.get("phone")), password: String(form.get("password")) });
      router.replace(afterListingAuth(session, returnListing));
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <AuthHeading title="Welcome back" subtitle="Sign in to your L-PRES account." />
    <form onSubmit={submit} className="grid gap-4">
      <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" placeholder="0801 234 5678" required />
      <AuthField label="Password" name="password" type="password" autoComplete="current-password" required />
      <Link href="/forgot-password" className={`justify-self-end text-sm ${linkClass}`}>Forgot your password?</Link>
      <AuthError error={error} />
      <button className={actionClass} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
    <p className="mt-6 text-sm text-[#526451]">Invited by an organization? <Link href={listingAuthPath("/invite", returnListing)} className={linkClass}>Accept your invitation</Link></p>
  </>;
}
