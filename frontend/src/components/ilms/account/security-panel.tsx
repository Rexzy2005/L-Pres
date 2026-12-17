"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ilmsLiveEnabled, ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, errorMessage, linkClass } from "@/app/(auth)/auth-fields";

export function SecurityPanel() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget, form = new FormData(element), password = String(form.get("password") ?? "");
    setError(""); setNotice("");
    if (password !== form.get("confirm")) { setError("Enter the same new password in both fields."); return; }
    setBusy(true);
    try {
      await ilmsRouteAuth.changePassword({ currentPassword: String(form.get("current") ?? ""), password });
      element.reset();
      setNotice(ilmsLiveEnabled ? "Password updated. Your other sessions have been signed out." : "Password updated. Other sessions for this browser account have been signed out.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function signOutAll() {
    setBusy(true); setError("");
    try { await ilmsRouteAuth.signOutAllSessions(); router.replace("/login"); }
    catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  return <section className="ilms-card max-w-3xl">
    <Link href="/workspace/account" className={`mb-5 inline-flex items-center gap-1.5 text-sm ${linkClass}`}><ChevronLeft size={17} aria-hidden="true" /> Account</Link>
    <form onSubmit={submit} className="grid gap-4">
      <AuthField label="Current password" name="current" type="password" autoComplete="current-password" maxLength={128} required />
      <AuthField label="New password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <AuthField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <button type="submit" className={actionClass} disabled={busy}>{busy ? "Please wait…" : "Change password"}</button>
    </form>
    {notice && <p role="status" className="mt-4 rounded-lg bg-[#e7efe5] px-3 py-2 text-sm text-[#244b35]">{notice}</p>}
    {error && <div className="mt-4"><AuthError error={error} /></div>}
    <section className="mt-8 rounded-xl bg-[#f3f6ef] p-4" aria-labelledby="sessions-heading">
      <h2 className="text-sm font-bold" id="sessions-heading">Sign-in sessions</h2>
      <p className="mt-1 text-sm text-[#526451]">{ilmsLiveEnabled ? "Sign out of every session for this account, including this one." : "Sign out of sessions for this account in this browser, including this tab."}</p>
      {confirmSignOut ? <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={actionClass} disabled={busy} onClick={signOutAll}>Confirm sign out</button>
        <button type="button" className={`min-h-11 text-sm ${linkClass}`} disabled={busy} onClick={() => setConfirmSignOut(false)}>Cancel</button>
      </div> : <button type="button" className={`mt-2 min-h-11 text-sm ${linkClass}`} onClick={() => setConfirmSignOut(true)}>{ilmsLiveEnabled ? "Sign out all sessions" : "Sign out all browser sessions"}</button>}
    </section>
    <Link href="/forgot-password" className={`mt-5 inline-block text-sm ${linkClass}`}>Forgot your password?</Link>
  </section>;
}
