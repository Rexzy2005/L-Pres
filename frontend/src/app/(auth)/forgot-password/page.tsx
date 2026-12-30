"use client";

import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, linkClass } from "../auth-fields";

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void ilmsRouteAuth.isPasswordRecoveryAvailable().then(value => { if (!cancelled) setAvailable(value); })
      .catch(() => { if (!cancelled) { setAvailable(false); setError("Could not check code delivery. Reload this page to try again."); } });
    return () => { cancelled = true; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget), phone = String(data.get("phone") ?? "");
    setError(""); setBusy(true);
    try {
      const challenge = await ilmsRouteAuth.requestPasswordReset(phone);
      sessionStorage.setItem("ilms.reset.pending", JSON.stringify({ phone, retryAt: challenge.retryAt }));
      router.push("/reset-password");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }

  return <>
    <div className="mb-4 inline-flex rounded-xl bg-[#e7efe5] p-3 text-[#244b35]"><ShieldCheck size={21} aria-hidden="true" /></div>
    <AuthHeading title="Reset your password" subtitle="Enter your registered phone number to request a verification code." />
    <form className="grid gap-4" onSubmit={submit}>
      <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" placeholder="0801 234 5678" required disabled={!available} />
      <AuthError error={error} />
      {!error && !available && <p role="status" className="rounded-lg bg-[#f4f5ee] px-3.5 py-3 text-sm text-[#405341]">{available === null ? "Checking code delivery…" : "Verification codes are unavailable right now."}</p>}
      <button type="submit" className={actionClass} disabled={!available || busy}>{busy ? "Requesting…" : "Request verification code"}</button>
    </form>
    <p className="mt-5 text-sm leading-6">Lost your phone or unable to receive a code? <Link href="/support" className={linkClass}>Get account help</Link></p>
    <Link href="/login" className={`mt-6 inline-flex items-center gap-2 text-sm ${linkClass}`}><ArrowLeft size={15} aria-hidden="true" /> Back to sign in</Link>
  </>;
}
