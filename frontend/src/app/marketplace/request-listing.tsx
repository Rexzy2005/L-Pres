"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { IlmsSession } from "@/lib/ilms-auth";
import { getRouteSession } from "@/lib/ilms-live-auth";
import { listingAuthPath } from "@/lib/marketplace-return";

const button = "flex min-h-11 w-full items-center justify-between gap-2 rounded-lg bg-[#edf0e9] px-3 text-left text-sm font-bold text-[#244a35] hover:bg-[#dee8da] disabled:opacity-60";

export function RequestListing({ id, title, buyer, buyerLabel, section, resumed = false }: {
  id: string; title: string; buyer: IlmsSession["role"]; buyerLabel: string; section: "exchange" | "market";
  resumed?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const destination = "/workspace/" + section + "?listing=" + id;
  const denied = "This listing can be requested by " + buyerLabel + ".";
  useEffect(() => {
    if (!resumed) return;
    let active = true;
    void getRouteSession().then((session) => {
      if (!active || !session?.onboardingComplete) return;
      if (session.role === buyer) setReady(true);
      else setNotice(denied);
    }, () => { if (active) setNotice("Your account could not be confirmed. Please try again."); });
    return () => { active = false; };
  }, [resumed, buyer, denied]);
  async function request() {
    setBusy(true);
    setNotice("");
    try {
      const session = await getRouteSession();
      if (!session) router.push(listingAuthPath("/login", id));
      else if (!session.onboardingComplete) router.push(listingAuthPath("/onboarding", id));
      else if (session.role === buyer) router.push(destination);
      else setNotice(denied);
    } catch {
      setNotice("Your account could not be confirmed. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="space-y-2">
    {ready ? <Link className={button} href={destination}>Review and request <ArrowRight size={16} aria-hidden="true" /></Link> :
      <button type="button" aria-label={"Request " + title} onClick={() => void request()} disabled={busy} className={button}>
        {busy ? "Opening…" : "Request item"} <ArrowRight size={16} aria-hidden="true" />
      </button>}
    {notice && <p role="status" className="text-sm leading-5 text-[#435442]">{notice}</p>}
  </div>;
}
