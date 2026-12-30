import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUpRight } from "lucide-react";

export function LivestockHero() {
  return (
    <section className="field-hero site-wrap" aria-labelledby="landing-title">
      <div className="field-copy">
        <p className="site-label">
          <svg viewBox="0 0 52 32" width="46" height="29" aria-hidden="true">
            <circle cx="26" cy="13" r="12" fill="#f4b84e" />
            <path d="M0 18Q17 10 42 29Q16 35 0 18Z" fill="#21543c" />
            <path d="M24 19Q38 11 52 15Q48 23 42 26Q32 21 24 19Z" fill="#81a25b" />
          </svg>
          Plateau State, Nigeria
        </p>
        <h1 id="landing-title">Your herd,<br /> <em>in good hands.</em></h1>
        <p className="field-copy-intro">Keep farm records, report animal illness and reach your local field team with L-PRES.</p>
        <div className="field-actions">
          <Link className="site-button" href="/register">Create a farmer account <ArrowUpRight size={19} aria-hidden /></Link>
          <Link className="site-link" href="#features">Explore ILMS <ArrowDown size={17} aria-hidden /></Link>
        </div>
      </div>
      <div className="field-scene">
        <Image priority unoptimized fill sizes="(min-width: 860px) 47vw, 100vw" src="/images/hero/herd.webp"
          alt="Cattle crossing a hillside pasture in the evening light" />
      </div>
    </section>
  );
}
