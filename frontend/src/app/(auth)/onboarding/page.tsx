"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { getIlmsSession, signOutIlms, type IlmsSession } from "@/lib/ilms-auth";
import { AuthHeading, linkClass } from "../auth-fields";
import { FarmSetupForm } from "../farm-setup";

export default function OnboardingPage() {
  const router = useRouter();
  const [session, setSession] = useState<IlmsSession | null>(null);
  useEffect(() => {
    const active = getIlmsSession();
    if (!active) router.replace("/login");
    else if (active.onboardingComplete) router.replace("/workspace");
    else setSession(active);
  }, [router]);
  if (!session) return <p role="status">Opening your account…</p>;
  return <>
    <AuthHeading title={session.role === "livestock-farmer" ? "Set up your farm" : "Where do you farm?"} subtitle={session.role === "livestock-farmer" ? "Tell us where you farm and what you rear. You can add animals later." : "Your location helps you find nearby agricultural exchange listings."} />
    <FarmSetupForm session={session} onSaved={() => router.replace("/workspace")} />
    <p className="mt-5 flex flex-wrap items-center gap-x-3 text-sm"><button type="button" className={linkClass} onClick={() => { signOutIlms(); router.replace("/login"); }}>Sign out and finish later</button><Link href="/forgot-password" className={linkClass}>Get help</Link></p>
  </>;
}
