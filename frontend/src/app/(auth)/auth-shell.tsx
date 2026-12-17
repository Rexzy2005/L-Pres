"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { LpresBrand } from "@/components/brand/lpres-brand";
import { listingAuthPath, listingReturn } from "@/lib/marketplace-return";

export function AuthShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const returnListing = listingReturn(params.toString());
  const accessTabs = ["/login", "/register"].includes(pathname);
  return (
    <main className="min-h-dvh bg-[#f4f5ee] p-0 text-[#20291f] sm:p-4 lg:p-6">
      <div className="mx-auto grid min-h-[calc(100dvh-3rem)] max-w-[1320px] overflow-hidden bg-white sm:rounded-3xl lg:grid-cols-[.85fr_1.15fr]">
        <aside className="relative hidden flex-col justify-end overflow-hidden bg-[#173a28] p-10 text-white lg:flex xl:p-14">
          <Image src="/images/lpres-grazing-livestock.svg" alt="Cattle and goats grazing on Nigerian farmland" fill unoptimized sizes="40vw" className="object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#102d20] via-[#102d20]/35 to-transparent" />
          <div className="relative max-w-lg">
            <p className="mb-5 text-sm font-semibold tracking-wide text-[#dce9c9]">L-PRES ILMS</p>
            <p className="font-serif text-5xl leading-[1.08]">Better records.<br />Stronger farms.</p>
            <p className="mt-4 max-w-sm text-base text-white/85">Manage livestock records, connect with agricultural partners and get support when you need it.</p>
          </div>
        </aside>
        <section className="min-w-0 p-5 sm:p-9 lg:p-11">
          <header className="mb-8 flex flex-wrap items-center justify-between gap-4 lg:mb-12">
            <Link href="/" aria-label="L-PRES home"><LpresBrand /></Link>
            <Link href={returnListing ? "/marketplace/" + returnListing : "/"} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#34573c]">{returnListing ? "Back to listing" : "Website"} <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </header>
          <div className="mx-auto w-full max-w-[510px]">
            {accessTabs && <nav aria-label="Account access" className="mb-7 grid grid-cols-2 gap-1 rounded-xl bg-[#eef2eb] p-1">
              {([["/login", "Sign in"], ["/register", "Create account"]] as const).map(([href, label]) => <Link key={href} href={listingAuthPath(href, returnListing)} aria-current={pathname === href ? "page" : undefined} className={`rounded-lg px-3 py-2.5 text-center text-sm font-semibold ${pathname === href ? "bg-white text-[#23452f] shadow-sm" : "text-[#48624d] hover:bg-white/60"}`}>{label}</Link>)}
            </nav>}
            {children}
          </div>
        </section>
      </div>
    </main>
  );
}
