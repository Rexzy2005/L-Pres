"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type InputHTMLAttributes } from "react";
import { afterListingAuth, listingReturn } from "@/lib/marketplace-return";
import { getRouteSession } from "@/lib/ilms-live-auth";

export const fieldClass = "min-h-12 min-w-0 w-full rounded-xl border border-[#c3cdbf] bg-white px-3.5 py-2.5 text-base text-[#20291f] placeholder:text-[#657664] focus:border-[#2d6447] focus:outline-2 focus:outline-[#2d6447] disabled:cursor-not-allowed disabled:bg-[#f4f5ef] disabled:opacity-70 read-only:bg-[#f4f5ef]";
export const actionClass = "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#244b35] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#193d2b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#244b35] disabled:opacity-60";
export const linkClass = "font-semibold text-[#285b40] underline underline-offset-4";
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : "We couldn't save this. Please try again.";

export function AuthHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return <div className="mb-6"><h1 className="font-serif text-4xl leading-tight tracking-tight">{title}</h1><p className="mt-2 text-[15px] leading-6 text-[#526451]">{subtitle}</p></div>;
}

export function AuthField({ label, className, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="grid min-w-0 gap-1.5 text-sm font-semibold">{label}<input {...input} className={[fieldClass, className].filter(Boolean).join(" ")} /></label>;
}

export function AuthError({ error }: { error: string }) {
  return error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-800">{error}</p> : null;
}

export function PrivacyAgreement() {
  const [show, setShow] = useState(false);
  return <div className="space-y-2">
    <label className="flex items-start gap-2.5 text-sm leading-6"><input className="mt-1.5 h-4 w-4 accent-[#244b35]" type="checkbox" name="privacy" required /><span>I have read the privacy notice.</span></label>
    <button type="button" aria-expanded={show} onClick={() => setShow(!show)} className={`text-sm ${linkClass}`}>{show ? "Hide privacy notice" : "Read privacy notice"}</button>
    {show && <div className="grid gap-2 rounded-lg bg-[#f3f6ef] p-3 text-sm leading-6 text-[#405341]">
      <p>ILMS uses your name and phone number to manage your account. Farm records and reports help you manage livestock and request support. Linked trackers report animal locations to help locate livestock.</p>
      <p>Private records and precise locations are restricted to authorized users. Relevant information may be shared with assigned officers to follow up on reports or support requests. Check what you make visible before sharing a listing.</p>
      <p>Some records may need to be kept for audit purposes. To ask about retention, request access or corrections, or raise a privacy concern, visit <Link href="/support" className={linkClass}>account support</Link>.</p>
    </div>}
  </div>;
}

export function useRedirectSignedIn() {
  const router = useRouter();
  useEffect(() => {
    let cancelled = false;
    // Public forms still let the user try signing in when the initial check
    // is unavailable; the submit handler surfaces any real service error.
    void getRouteSession().then(session => {
      if (!cancelled && session) router.replace(afterListingAuth(session, listingReturn(window.location.search)));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [router]);
  return router;
}
