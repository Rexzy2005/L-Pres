"use client";

import Link from "next/link";
import { Bell, ChevronRight, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { IlmsSession } from "@/lib/ilms-auth";
import { ilmsRouteAuth, signOutRoute } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, errorMessage, linkClass } from "@/app/(auth)/auth-fields";
import { FarmSetupForm } from "@/app/(auth)/farm-setup";

export function ProfilePanel({account,onChange}:{account:IlmsSession;onChange:()=>Promise<void>}) {
  const router = useRouter();
  const [session,setSession] = useState(account);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [activation, setActivation] = useState(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(""); setNotice("");
    try { setSession(await ilmsRouteAuth.updateProfile(String(form.get("name")))); await onChange(); setNotice("Profile saved."); }
    catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function signOut() {
    setBusy(true); setError("");
    try { await signOutRoute(); router.replace("/login"); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  const farmer = ["livestock-farmer", "crop-farmer"].includes(session.role);
  return <section className="ilms-card max-w-3xl">
    <header className="ilms-cardhead"><h2>Personal details</h2></header>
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
      <FarmSetupForm key={String(activation)} session={session} activateLivestock={activation} onSaved={saved => { setSession(saved); setActivation(false); setNotice("Farm information saved."); void onChange(); }} />
    </section>}
    <nav aria-label="Account settings" className="mt-8 grid gap-2">
      <Link href="/workspace/account/settings" className="flex min-h-12 items-center gap-3 rounded-xl bg-[#eef3eb] px-3.5 text-sm font-semibold text-[#244b35] hover:bg-[#e4ede0]"><Bell size={18} aria-hidden="true" />Notification preferences<ChevronRight size={17} className="ml-auto" aria-hidden="true" /></Link>
      <Link href="/workspace/account/security" className="flex min-h-12 items-center gap-3 rounded-xl bg-[#eef3eb] px-3.5 text-sm font-semibold text-[#244b35] hover:bg-[#e4ede0]"><ShieldCheck size={18} aria-hidden="true" />Account security<ChevronRight size={17} className="ml-auto" aria-hidden="true" /></Link>
    </nav>
    {notice && <p role="status" className="mt-4 text-sm font-semibold text-[#244b35]">{notice}</p>}
    <button type="button" onClick={() => void signOut()} disabled={busy} className={`mt-7 text-sm ${linkClass}`}>Sign out</button>
  </section>;
}
