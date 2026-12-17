"use client";

import Link from "next/link";
import { Bell, ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { getIlmsSession, ilmsAuth, ilmsNotificationPreferences, type IlmsNotificationPreferences } from "@/lib/ilms-auth";
import { actionClass, AuthError, AuthHeading, errorMessage, linkClass } from "../../auth-fields";

const categories: { key: keyof IlmsNotificationPreferences; title: string; details: string }[] = [
  { key: "healthAdvisories", title: "Animal health updates", details: "Advisories, health case updates and requests to follow up." },
  { key: "farmReminders", title: "Farm reminders", details: "Vaccination and other scheduled farm follow-ups." },
  { key: "messages", title: "New messages", details: "Updates to conversations you take part in." },
  { key: "exchangeUpdates", title: "Exchange and market updates", details: "Requests and changes relating to marketplace activity." },
  { key: "extensionUpdates", title: "Extension and field visits", details: "Assistance requests, assignments and field activity." },
];

export default function NotificationSettingsPage() {
  const router = useRouter();
  const [preferences, setPreferences] = useState<IlmsNotificationPreferences | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const session = getIlmsSession();
    if (!session) { router.replace("/login"); return; }
    if (!session.onboardingComplete) { router.replace("/onboarding"); return; }
    setPreferences(ilmsNotificationPreferences(session));
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!preferences) return;
    setBusy(true); setError(""); setNotice("");
    try {
      setPreferences(ilmsNotificationPreferences(await ilmsAuth.updateNotificationPreferences(preferences)));
      setNotice("Notification preferences saved.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  if (!preferences) return <p role="status">Loading preferences…</p>;
  return <>
    <Link href="/account" className={`mb-5 inline-flex items-center gap-1.5 text-sm ${linkClass}`}><ChevronLeft size={17} aria-hidden="true" /> Account</Link>
    <div className="mb-4 w-fit rounded-xl bg-[#e7efe5] p-3 text-[#244b35]"><Bell size={21} aria-hidden="true" /></div>
    <AuthHeading title="Notification preferences" subtitle="Choose the updates you want in your notification centre. Account and safety notices stay on." />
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
  </>;
}
