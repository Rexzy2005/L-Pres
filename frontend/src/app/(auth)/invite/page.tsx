"use client";

import { useState, type FormEvent } from "react";
import { afterListingAuth, listingReturn } from "@/lib/marketplace-return";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, PrivacyAgreement, useRedirectSignedIn } from "../auth-fields";

export default function InvitePage() {
  const router = useRedirectSignedIn();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      const session = await ilmsRouteAuth.acceptInvite({ code: String(form.get("code")), fullName: String(form.get("name")), phone: String(form.get("phone")), password: String(form.get("password")), acceptedPrivacy: form.has("privacy") });
      router.replace(afterListingAuth(session, listingReturn(window.location.search)));
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <AuthHeading title="Accept your invitation" subtitle="Enter the invitation code and phone number assigned to you by your L-PRES contact." />
    <form onSubmit={submit} className="grid gap-4">
      <AuthField label="Invitation code" name="code" required autoCapitalize="none" spellCheck={false} />
      <AuthField label="Full name" name="name" autoComplete="name" required minLength={2} maxLength={100} />
      <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" required />
      <AuthField label="New password (at least 8 characters)" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <PrivacyAgreement />
      <AuthError error={error} />
      <button className={actionClass} disabled={busy}>{busy ? "Setting up account…" : "Accept invitation"}</button>
    </form>
  </>;
}
