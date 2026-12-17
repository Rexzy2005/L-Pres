"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { IlmsSession } from "@/lib/ilms-auth";
import { afterListingAuth, listingAuthPath, listingReturn } from "@/lib/marketplace-return";
import { getRouteSession, signOutRoute } from "@/lib/ilms-live-auth";
import { AuthError, AuthHeading, errorMessage, linkClass } from "../auth-fields";
import { FarmSetupForm } from "../farm-setup";

export default function OnboardingPage() {
  const router = useRouter();
  const [session, setSession] = useState<IlmsSession | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void getRouteSession().then(active => {
      if (cancelled) return;
      if (!active) router.replace(listingAuthPath("/login", listingReturn(window.location.search)));
      else if (active.onboardingComplete) router.replace(afterListingAuth(active, listingReturn(window.location.search)));
      else setSession(active);
    }).catch(cause => { if (!cancelled) setError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [router, attempt]);
  async function signOut() {
    setSigningOut(true);
    setError("");
    try { await signOutRoute(); router.replace(listingAuthPath("/login", listingReturn(window.location.search))); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setSigningOut(false); }
  }
  if (!session) return error ? <div className="grid gap-4">
    <AuthError error={error} />
    <button type="button" className={linkClass} onClick={() => { setError(""); setAttempt(n => n + 1); }}>Try again</button>
  </div> : <p role="status">Opening your account…</p>;
  return <>
    <AuthHeading title={session.role === "livestock-farmer" ? "Set up your farm" : "Where do you farm?"} subtitle={session.role === "livestock-farmer" ? "Tell us where you farm and what you rear. You can add animals later." : "Your location helps you find nearby agricultural exchange listings."} />
    <FarmSetupForm session={session} onSaved={() => router.replace(afterListingAuth({ ...session, onboardingComplete: true }, listingReturn(window.location.search)))} />
    {error && <div className="mt-4"><AuthError error={error} /></div>}
    <p className="mt-5 flex flex-wrap items-center gap-x-3 text-sm"><button type="button" className={linkClass} onClick={() => void signOut()} disabled={signingOut}>Sign out and finish later</button><Link href="/forgot-password" className={linkClass}>Get help</Link></p>
  </>;
}
