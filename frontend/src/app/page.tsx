import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ClipboardList, Handshake, HeartPulse, MapPin, MessageSquare, Sprout, Users } from "lucide-react";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";

const capabilities = [
  { icon: ClipboardList, title: "Manage livestock records", detail: "Register individual animals and groups. Keep feeding, production, breeding, sales and expenses together." },
  { icon: HeartPulse, title: "Report animal illness", detail: "Send health concerns for professional review and find relevant disease advisories." },
  { icon: MapPin, title: "Track and protect livestock", detail: "Connect supported devices, check last reported locations and report missing animals." },
  { icon: Sprout, title: "Exchange feed and manure", detail: "Find agricultural by-products or processed manure and contact the farmer who listed it." },
  { icon: Handshake, title: "Connect with market partners", detail: "Make eligible livestock available to approved commodity marketing institutions." },
  { icon: Users, title: "Request extension support", detail: "Ask for help, follow requests and receive guidance from the relevant extension team." },
  { icon: MessageSquare, title: "Keep conversations in context", detail: "Follow messages, case updates and announcements from the people involved." },
];

const workspaces = [
  { title: "Livestock farmers", detail: "Manage animals, farm activity and tracking across species." },
  { title: "Crop farmers", detail: "List agricultural by-products and find processed manure." },
  { title: "Market partners", detail: "Find eligible livestock and contact farmers through an approved account." },
  { title: "Extension workers", detail: "Follow assigned farmers, cases and field activities." },
  { title: "L-PRES personnel", detail: "Coordinate health, extension, market and security operations within assigned responsibilities." },
];

const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#244a35] px-5 py-3 text-sm font-semibold text-white hover:bg-[#173624]";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <PublicHeader />
      <main id="main-content">
        <section aria-labelledby="landing-title" className="bg-[#edf1e7] px-5 py-10 sm:px-8 sm:py-16 lg:py-20">
          <div className="mx-auto grid max-w-7xl items-center gap-9 lg:grid-cols-[.9fr_1.1fr] lg:gap-16">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[.13em] text-[#4d644b]">
                <MapPin size={15} aria-hidden="true" /> Plateau State, Nigeria
              </p>
              <h1 id="landing-title" className="mt-5 max-w-[14ch] text-[clamp(2.65rem,6vw,4.85rem)] leading-[.99] tracking-[-.045em]">
                Better records. Better livestock care.
              </h1>
              <p className="mt-5 max-w-lg text-base leading-7 text-[#435442] sm:text-lg sm:leading-8">
                Keep track of your animals, report concerns early and reach the people who can help. For cattle, goats, sheep, poultry and other livestock.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/register" className={action}>Create a farmer account <ArrowRight size={16} aria-hidden="true" /></Link>
                <Link href="/#features" className="inline-flex min-h-11 items-center rounded-lg px-3 py-3 text-sm font-semibold text-[#244a35] hover:underline">Explore ILMS</Link>
              </div>
            </div>
            <figure>
              <div className="relative aspect-[3/2] overflow-hidden rounded-xl bg-[#c8d3c4]">
                <Image src="/images/lpres-grazing-livestock.svg" alt="Cattle and goats grazing on green farmland in Nigeria" fill priority unoptimized sizes="(max-width: 1023px) 94vw, 55vw" className="object-cover" />
              </div>
              <figcaption className="mt-2 text-xs text-[#4d644b]">
                Nigerian farmland · <a className="underline" href="https://commons.wikimedia.org/wiki/File:Cattle_and_goats_grazing_on_farmland,_Nigeria.jpg">Photo by Fulani215</a>
              </figcaption>
            </figure>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className="scroll-mt-24 px-5 py-12 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-7xl">
            <p className="text-xs font-bold uppercase tracking-[.13em] text-[#4d644b]">Platform features</p>
            <h2 id="features-title" className="mt-3 text-4xl leading-tight tracking-tight sm:text-5xl">From daily records to coordinated support</h2>
            <ul className="mt-7 grid gap-x-9 sm:grid-cols-2 lg:grid-cols-3">
              {capabilities.map(({ icon: Icon, title, detail }) => (
                <li key={title} className="grid grid-cols-[2.75rem_1fr] gap-3 py-5 shadow-[0_-1px_0_#e0e6dc]">
                  <span className="grid size-10 place-items-center rounded-lg bg-[#e8eee3] text-[#244a35]"><Icon size={20} aria-hidden="true" /></span>
                  <div>
                    <h3 className="font-sans text-base font-semibold text-[#1c3d28]">{title}</h3>
                    <p className="mt-1 max-w-md text-sm leading-6 text-[#465747]">{detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="who-it-is-for" aria-labelledby="workspaces-title" className="scroll-mt-24 bg-[#f0f3ec] px-5 py-12 sm:px-8 sm:py-16">
          <div className="mx-auto grid max-w-7xl gap-9 lg:grid-cols-[.9fr_1.1fr] lg:gap-16">
            <div>
              <p className="text-xs font-bold uppercase tracking-[.13em] text-[#4d644b]">Who it’s for</p>
              <h2 id="workspaces-title" className="mt-3 max-w-[16ch] text-4xl leading-tight tracking-tight sm:text-5xl">The right tools for each role</h2>
              <Link href="/login" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#244a35] hover:underline">Sign in to your account <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <ul>
              {workspaces.map(({ title, detail }) => (
                <li key={title} className="grid gap-1 py-3 shadow-[0_-1px_0_#d9e2d5] sm:grid-cols-[minmax(0,11rem)_1fr] sm:gap-4">
                  <h3 className="font-sans text-base font-semibold text-[#1c3d28]">{title}</h3>
                  <p className="text-sm leading-6 text-[#465747]">{detail}</p>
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
