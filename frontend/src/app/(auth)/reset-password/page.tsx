"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, linkClass } from "../auth-fields";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [clock, setClock] = useState(0);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void ilmsRouteAuth.isPasswordRecoveryAvailable().then(value => { if (!cancelled) setAvailable(value); })
      .catch(() => { if (!cancelled) { setAvailable(false); setError("Could not check code delivery. Reload this page to try again."); } });
    try {
      const pending = JSON.parse(sessionStorage.getItem("ilms.reset.pending") ?? "null");
      if (pending && typeof pending.phone === "string") {
        setPhone(pending.phone);
        setRetryAt(Number(pending.retryAt) || 0);
        setNotice("If the account is eligible, check the registered phone for a code. Codes expire after 10 minutes.");
      }
    } catch { /* If no request is available, the user may still enter their number and code. */ }
    setClock(Date.now());
    const tick = window.setInterval(() => setClock(Date.now()), 1000);
    return () => { cancelled = true; window.clearInterval(tick); };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget), password = String(data.get("password") ?? "");
    setError(""); setNotice("");
    if (password !== data.get("confirm")) { setError("Enter the same new password in both fields."); return; }
    setBusy(true);
    try {
      await ilmsRouteAuth.completePasswordReset({ phone, code: String(data.get("code") ?? ""), password });
      sessionStorage.removeItem("ilms.reset.pending");
      setComplete(true);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function resend() {
    setBusy(true); setError(""); setNotice("");
    try {
      const challenge = await ilmsRouteAuth.requestPasswordReset(phone);
      setRetryAt(challenge.retryAt);
      sessionStorage.setItem("ilms.reset.pending", JSON.stringify({ phone, retryAt: challenge.retryAt }));
      setNotice("If the account is eligible, check the registered phone for a code. Codes expire after 10 minutes.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  const waiting = Math.max(0, Math.ceil((retryAt - clock) / 1000));
  return <>
    <div className="mb-4 inline-flex rounded-xl bg-[#e7efe5] p-3 text-[#244b35]"><KeyRound size={21} aria-hidden="true" /></div>
    <AuthHeading title={complete ? "Password updated" : "Choose a new password"} subtitle={complete ? "Sign in again with your new password." : "Enter your verification code and set your new password."} />
    {complete ? <button type="button" className={actionClass} onClick={() => router.replace("/login")}>Go to sign in</button> : <>
      <form className="grid gap-4" onSubmit={submit}>
        <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} disabled={!available} required />
        <AuthField label="Verification code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} disabled={!available} required />
        <AuthField label="New password" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} disabled={!available} required />
        <AuthField label="Confirm new password" name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={128} disabled={!available} required />
        <AuthError error={error} />
        {notice && <p role="status" className="rounded-lg bg-[#eef4ec] px-3 py-2 text-sm text-[#405341]">{notice}</p>}
        {available === false && <p role="status" className="text-sm text-[#405341]">Reset delivery is not yet connected. Contact L-PRES for account assistance.</p>}
        <button type="submit" className={actionClass} disabled={!available || busy}>{busy ? "Please wait…" : "Set new password"}</button>
      </form>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <button type="button" className={`${linkClass} disabled:cursor-not-allowed disabled:opacity-60`} onClick={resend} disabled={!available || !phone || busy || waiting > 0}>{waiting > 0 ? `Request another code in ${waiting}s` : "Request another code"}</button>
        <Link href="/login" className={linkClass}>Back to sign in</Link>
      </div>
    </>}
  </>;
}
