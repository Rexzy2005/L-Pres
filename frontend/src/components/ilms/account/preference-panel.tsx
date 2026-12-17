"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ilmsNotificationPreferences, type IlmsNotificationPreferences,type IlmsSession } from "@/lib/ilms-auth";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, errorMessage, linkClass } from "@/app/(auth)/auth-fields";

const categories: { key: keyof IlmsNotificationPreferences; title: string; details: string }[] = [
  { key: "healthAdvisories", title: "Animal health updates", details: "Advisories, health case updates and requests to follow up." },
  { key: "farmReminders", title: "Farm reminders", details: "Vaccination and other scheduled farm follow-ups." },
  { key: "messages", title: "New messages", details: "Updates to conversations you take part in." },
  { key: "exchangeUpdates", title: "Exchange and market updates", details: "Requests and changes relating to marketplace activity." },
  { key: "extensionUpdates", title: "Extension and field visits", details: "Assistance requests, assignments and field activity." },
];

export function PreferencePanel({account,onChange}:{account:IlmsSession;onChange:()=>Promise<void>}) {
  const [preferences, setPreferences] = useState(()=>ilmsNotificationPreferences(account));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      setPreferences(ilmsNotificationPreferences(await ilmsRouteAuth.updateNotificationPreferences(preferences)));
      await onChange();
      setNotice("Notification preferences saved.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  return <section className="ilms-card max-w-3xl">
    <Link href="/workspace/account" className={`mb-5 inline-flex items-center gap-1.5 text-sm ${linkClass}`}><ChevronLeft size={17} aria-hidden="true" /> Account</Link>
    <form onSubmit={submit} className="grid gap-5">
      <fieldset className="overflow-hidden rounded-xl bg-[#f3f6ef] px-4">
        <legend className="sr-only">In-app notification categories</legend>
        {categories.map(item => <label key={item.key} className="flex cursor-pointer items-start justify-between gap-4 border-b border-[#e3eadc] py-3.5 last:border-b-0">
          <span className="min-w-0"><span className="block text-sm font-bold">{item.title}</span><span className="block text-sm text-[#526451]">{item.details}</span></span>
          <input className="mt-0.5 h-5 w-5 shrink-0 accent-[#244b35]" type="checkbox" checked={preferences[item.key]} onChange={e => { setNotice(""); setPreferences({ ...preferences, [item.key]: e.target.checked }); }} />
        </label>)}
      </fieldset>
      <AuthError error={error} />
      {notice && <p role="status" className="text-sm font-semibold text-[#244b35]">{notice}</p>}
      <button type="submit" className={actionClass} disabled={busy}>{busy ? "Saving…" : "Save preferences"}</button>
    </form>
  </section>;
}
