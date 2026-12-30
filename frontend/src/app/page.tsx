import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, BellRing, ChevronDown, ClipboardList, HeartPulse, MapPin, MessagesSquare, Users } from "lucide-react";
import { LivestockHero } from "@/components/landing/livestock-hero";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { CategoryPhoto } from "./marketplace/category-photo";
import { kindSchema } from "./marketplace/_catalogue";
import "@/components/landing/landing-page.css";

const features = [
  { icon: ClipboardList, title: "Keep farm records", detail: "Register animals and groups. Record births, feeding, sales and expenses as they happen." },
  { icon: HeartPulse, title: "Report animal illness", detail: "Send symptoms you notice in your animals for veterinary review." },
  { icon: MapPin, title: "Locate livestock", detail: "View the last position from a supported tracker or report a missing animal." },
  { icon: Users, title: "Ask for field support", detail: "Request help from an extension worker and keep track of farm visits." },
  { icon: BellRing, title: "Early Disease Alerts", detail: "See in-app warnings when authorities confirm an outbreak nearby. SMS delivery is planned." },
  { icon: MessagesSquare, title: "Follow up on a case", detail: "Read messages from your field team and reply to questions about an open case." },
];

const workspaces = [
  { title: "Livestock farmers", detail: "Register animals, track income and expenses, and ask for help with animal health.", href: "/register" },
  { title: "Crop farmers", detail: "List crop residues for livestock farmers and find processed manure for your fields.", href: "/register" },
  { title: "Market partners", detail: "An approved representative can enquire about livestock on behalf of their organisation.", href: "/invite" },
  { title: "Extension workers", detail: "Respond to requests from your assigned farmers and record visits in the field.", href: "/invite" },
  { title: "L-PRES personnel", detail: "Manage health, security, extension or market activities in your assigned areas.", href: "/invite" },
];

const categories = { feed: "Animal feed", manure: "Processed manure", livestock: "Livestock" };

export default function HomePage() {
  return (
    <div className="public-site landing-page">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <PublicHeader overPhoto />
      <main id="main-content" tabIndex={-1}>
        <LivestockHero />
        <section id="features" className="field-tools site-wrap" aria-labelledby="features-title">
          <div className="field-portrait">
            <Image fill unoptimized src="/images/hero/health.webp" sizes="(min-width: 960px) 36vw, 100vw"
              alt="A field worker examining a goat during a farm visit" />
          </div>
          <div>
            <p className="site-label">Farm management</p>
            <h2 id="features-title">Caring for your herd, <em>day by day.</em></h2>
            <ul>
              {features.map(({ icon: Icon, title, detail }) => (
                <li key={title}>
                  <Icon aria-hidden size={25} strokeWidth={1.7} />
                  <div><h3>{title}</h3><p>{detail}</p></div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="marketplace" className="field-market" aria-labelledby="market-title">
          <div className="site-wrap">
            <div className="field-market-heading">
              <div>
                <p className="site-label">Across Plateau State</p>
                <h2 id="market-title">Farm marketplace</h2>
              </div>
              <Link className="site-link" href="/marketplace" prefetch={false}>View all listings <ArrowRight size={19} aria-hidden /></Link>
            </div>
            <ul>
              {kindSchema.options.map(kind => (
                <li key={kind}>
                  <Link href={"/marketplace?category=" + kind} prefetch={false}>
                    <CategoryPhoto kind={kind} decorative />
                    <span>{categories[kind]} <ArrowUpRight size={23} aria-hidden /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="who-it-is-for" className="field-roles" aria-labelledby="workspaces-title">
          <div className="site-wrap">
            <div className="field-portrait">
              <Image fill unoptimized src="/images/hero/communication.webp" sizes="(min-width: 960px) 42vw, 100vw"
                alt="An extension worker talking with a livestock farmer during a field visit" />
            </div>
            <div>
              <p className="site-label">Who it’s for</p>
              <h2 id="workspaces-title">Choose your role.</h2>
              <p>Farmers can register directly. Partners and staff need an invitation from L-PRES.</p>
              <div className="field-role-options">
                {workspaces.map(({ title, detail, href }, index) => (
                  <details key={title} open={index === 0}>
                    <summary>{title}<ChevronDown size={20} aria-hidden /></summary>
                    <p>{detail}</p>
                    <Link className="site-link" href={href}>
                      {href === "/register" ? "Create a farmer account" : "Accept an invitation"} <ArrowRight size={17} aria-hidden />
                    </Link>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
