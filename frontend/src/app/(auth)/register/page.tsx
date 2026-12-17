"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { PublicRole } from "@/lib/ilms-auth";
import { afterListingAuth, listingAuthPath, listingReturn } from "@/lib/marketplace-return";
import { ilmsRouteAuth } from "@/lib/ilms-live-auth";
import { actionClass, AuthError, AuthField, AuthHeading, errorMessage, linkClass, PrivacyAgreement, useRedirectSignedIn } from "../auth-fields";

export default function RegisterPage() {
  const router = useRedirectSignedIn();
  const returnListing = listingReturn(useSearchParams().toString());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      const session = await ilmsRouteAuth.register({ fullName: String(form.get("name")), phone: String(form.get("phone")), password: String(form.get("password")), role: String(form.get("role")) as PublicRole, acceptedPrivacy: form.has("privacy") });
      router.replace(afterListingAuth(session, returnListing));
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <>
    <AuthHeading title="Create your account" subtitle="Choose the option that best describes your work." />
    <form onSubmit={submit} className="grid gap-4">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">What do you do?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#b9c6b6] p-3 has-checked:border-[#36724b] has-checked:bg-[#f2f7ee]"><input className="mt-1 accent-[#244b35]" name="role" type="radio" value="livestock-farmer" required /><span><strong className="block text-sm">I rear livestock</strong><span className="text-sm text-[#526451]">Manage animals and farm records.</span></span></label>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#b9c6b6] p-3 has-checked:border-[#36724b] has-checked:bg-[#f2f7ee]"><input className="mt-1 accent-[#244b35]" name="role" type="radio" value="crop-farmer" required /><span><strong className="block text-sm">I grow crops</strong><span className="text-sm text-[#526451]">Offer crop by-products and find manure.</span></span></label>
        </div>
      </fieldset>
      <AuthField label="Full name" name="name" autoComplete="name" required minLength={2} maxLength={100} />
      <AuthField label="Phone number" name="phone" type="tel" autoComplete="tel" placeholder="0801 234 5678" required />
      <AuthField label="Password (at least 8 characters)" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required />
      <PrivacyAgreement />
      <AuthError error={error} />
      <button className={actionClass} disabled={busy}>{busy ? "Creating account…" : "Continue"}</button>
    </form>
    <p className="mt-6 text-sm text-[#526451]">Market partner, extension worker or L-PRES staff? <Link href={listingAuthPath("/invite", returnListing)} className={linkClass}>Accept an invitation</Link></p>
  </>;
}
