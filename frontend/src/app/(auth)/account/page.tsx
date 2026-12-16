"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getIlmsSession, ilmsAuth, ilmsRoleName, signOutIlms, type IlmsSession } from "@/lib/ilms-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, linkClass } from "../auth-fields";
import { FarmSetupForm } from "../farm-setup";

export default function AccountPage() {
  const router = useRouter();
  const [session, setSession] = useState<IlmsSession | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [activation, setActivation] = useState(false);
  useEffect(() => {
    const active = getIlmsSession();
    if (!active) router.replace("/login");
    else if (!active.onboardingComplete) router.replace("/onboarding");
    else setSession(active);
  }, [router]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(""); setNotice("");
    try { setSession(await ilmsAuth.updateProfile(String(form.get("name")))); setNotice("Profile saved."); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  if (!session) return <p role="status">Opening your account…</p>;
  const farmer = ["livestock-farmer", "crop-farmer"].includes(session.role);
  return <>
    <Link href="/workspace" className={`mb-5 inline-block text-sm ${linkClass}`}>Back to workspace</Link>
    <AuthHeading title="Your account" subtitle={ilmsRoleName(session.role)} />
    <form onSubmit={save} className="grid gap-4">
      <AuthField label="Full name" name="name" defaultValue={session.fullName} autoComplete="name" required minLength={2} maxLength={100} />
      <AuthField label="Phone number" value={session.phone} readOnly />
      {session.organization && <p className="text-sm text-[#405341]">Organization: {session.organization}</p>}
      <AuthError error={error} />
      <button className={actionClass} disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
    {farmer && <section className="mt-8 border-t border-[#dce5d9] pt-6" aria-labelledby="farm-heading">
      <h2 id="farm-heading" className="mb-4 font-serif text-2xl">{session.role === "livestock-farmer" ? "Farm information" : "Farm location"}</h2>
      {session.role === "crop-farmer" && <button className={`mb-4 text-sm ${linkClass}`} type="button" aria-expanded={activation} onClick={() => setActivation(!activation)}>{activation ? "Keep crop farmer account" : "I also rear livestock"}</button>}
      <FarmSetupForm key={String(activation)} session={session} activateLivestock={activation} onSaved={saved => { setSession(saved); setActivation(false); setNotice("Farm information saved."); }} />
    </section>}
    {notice && <p role="status" className="mt-4 text-sm font-semibold text-[#244b35]">{notice}</p>}
    <button type="button" onClick={() => { signOutIlms(); router.replace("/login"); }} className={`mt-7 text-sm ${linkClass}`}>Sign out</button>
  </>;
}
