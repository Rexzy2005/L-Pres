import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ILMS_PRODUCT_NAME } from "@/components/brand/lpres-brand";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";

export const metadata: Metadata = {
  title: "About ILMS | L-PRES",
  description: "About the L-PRES Integrated Livestock Management System initiative in Plateau State.",
};

const purpose = [
  { title: "Keep dependable farm records", detail: "Bring animal registration, herd counts and daily records together across cattle, sheep, goats, poultry and other supported livestock." },
  { title: "Connect farmers and field teams", detail: "Direct health reports and extension requests to the appropriate people. Give farmers access to relevant advice, notices and follow-ups." },
  { title: "Improve access to resources and markets", detail: "Help crop and livestock farmers find useful by-products and processed manure, and help livestock farmers connect with authorized commodity marketing partners." },
  { title: "Support livestock security", detail: "Bring animal identification, supported tracking devices and missing-livestock reporting together without making private locations public." },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
      <PublicHeader currentPage="about" />
      <main>
        <section className="bg-[#edf1e7] px-5 py-14 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-7xl">
            <p className="text-xs font-bold uppercase tracking-[.13em] text-[#4d644b]">About ILMS</p>
            <h1 className="mt-4 max-w-4xl text-[clamp(2.4rem,5vw,4.3rem)] leading-[1.05] tracking-tight">{ILMS_PRODUCT_NAME}</h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-[#435442] sm:text-lg">
              ILMS is being developed for livestock and crop farmers and the teams that support them in Plateau State. It brings existing farm work and institutional coordination together without replacing a farmer’s own judgement or an officer’s professional review.
            </p>
          </div>
        </section>
        <section aria-labelledby="about-purpose" className="px-5 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto grid max-w-7xl gap-7 lg:grid-cols-[.8fr_1.2fr]">
            <div>
              <h2 id="about-purpose" className="text-4xl leading-tight tracking-tight">What the system is for</h2>
              <Link href="/#features" className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#244a35] hover:underline">
                Explore the features <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <ul>
              {purpose.map(({ title, detail }) => (
                <li key={title} className="py-4 shadow-[0_-1px_0_#e0e6dc]">
                  <h3 className="font-sans font-semibold text-[#1c3d28]">{title}</h3>
                  <p className="mt-1 max-w-prose text-sm leading-6 text-[#465747]">{detail}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
