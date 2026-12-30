import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BellRing, ClipboardList, HeartPulse, MapPin, MessagesSquare, Plus, Users } from "lucide-react";
import { LandingHeader } from "@/components/landing/landing-header";
import { LivestockHero } from "@/components/landing/livestock-hero";
import { PublicFooter } from "@/components/layout/public-footer";
import { groups, kindSchema } from "./marketplace/_catalogue";
import "@/components/landing/landing-page.css";

const capabilities = [
  { icon: ClipboardList, title: "Keep farm records", detail: "Register animals and groups. Record births, feed, sales and expenses as they happen." },
  { icon: MapPin, title: "Locate livestock", detail: "Check the last position from a supported tracker or report a missing animal." },
  { icon: HeartPulse, title: "Report animal illness", detail: "Send symptoms you notice in your animals for veterinary review." },
  { icon: BellRing, title: "Early Disease Alerts", detail: "See in-app warnings when authorities confirm an outbreak nearby. SMS delivery is planned." },
  { icon: Users, title: "Ask for field support", detail: "Request help from an extension worker and follow up on farm visits." },
  { icon: MessagesSquare, title: "Stay in touch", detail: "Read messages from your support team and check for updates on open cases." },
];

const workspaces = [
  { title: "Livestock farmers", detail: "Keep a record of each animal or group, track income and expenses, and ask for help with animal health.", href: "/register" },
  { title: "Crop farmers", detail: "List crop residues for livestock farmers and look for processed manure for your fields.", href: "/register" },
  { title: "Market partners", detail: "Use your invitation to set up an account. Approved representatives can enquire about eligible livestock on behalf of their organisation.", href: "/invite" },
  { title: "Extension workers", detail: "Use your invitation to see your assigned farmers, respond to requests and record field visits.", href: "/invite" },
  { title: "L-PRES personnel", detail: "Accept your invitation to work on health, security, extension or market activities in your assigned areas.", href: "/invite" },
];

const categories = { feed: "Animal feed", manure: "Processed manure", livestock: "Livestock" };

export default function HomePage() {
  return (
    <div className="landing-page">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <LandingHeader />
      <main id="main-content" tabIndex={-1}>
        <LivestockHero />

        <section id="features" className="landing-wrap landing-section" aria-labelledby="features-title">
          <p className="landing-kicker">Platform features</p>
          <h2 id="features-title">Everyday tools for your farm.</h2>
          <div className="landing-features">
            <div className="landing-photo">
              <Image fill unoptimized src="/images/hero/field.webp" sizes="(min-width: 960px) 34vw, 100vw"
                alt="A farmer with a collared cow overlooking a pasture" />
            </div>
            <ul>
              {capabilities.map(({ icon: Icon, title, detail }) => (
                <li key={title}>
                  <Icon aria-hidden size={27} strokeWidth={1.55} />
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="marketplace" className="landing-market" aria-labelledby="market-title">
          <div className="landing-wrap">
            <div>
              <p className="landing-kicker">Marketplace</p>
              <h2 id="market-title">From farm to farm.</h2>
              <p>Browse public listings across Plateau State. Sign in to request an item using an eligible account.</p>
              <Link className="landing-link" href="/marketplace" prefetch={false}>
                View all listings <ArrowRight size={18} aria-hidden />
              </Link>
            </div>
            <ul>
              {kindSchema.options.map(kind => (
                <li key={kind}>
                  <Link href={"/marketplace?category=" + kind} prefetch={false}>
                    <Image unoptimized width={96} height={64} src={groups[kind].image} alt="" />
                    {categories[kind]}
                    <ArrowUpRight aria-hidden size={23} strokeWidth={1.5} />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="who-it-is-for" className="landing-wrap landing-section landing-roles" aria-labelledby="workspaces-title">
          <div>
            <p className="landing-kicker">Who it’s for</p>
            <h2 id="workspaces-title">Find your workspace.</h2>
            <p>Farmers can register directly. Partners and staff need an invitation from L-PRES.</p>
            <div className="landing-photo">
              <Image fill unoptimized src="/images/hero/communication.webp" sizes="(min-width: 800px) 40vw, 100vw"
                alt="A farmer and an extension worker discussing a farm visit" />
            </div>
          </div>
          <div className="landing-roles-list">
            {workspaces.map(({ title, detail, href }, index) => (
              <details key={title} open={index === 0}>
                <summary>{title}<Plus size={22} strokeWidth={1.6} aria-hidden /></summary>
                <p>{detail}</p>
                <Link className="landing-link" href={href}>
                  {href === "/register" ? "Create a farmer account" : "Accept an invitation"} <ArrowRight size={18} aria-hidden />
                </Link>
              </details>
            ))}
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
