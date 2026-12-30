import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { LpresBrand } from "@/components/brand/lpres-brand";
import "./public-site.css";

export function PublicFooter() {
  return (
    <footer className="site-footer">
      <div className="site-wrap">
        <div>
          <Link href="/" aria-label="L-PRES ILMS home"><LpresBrand size={42} /></Link>
          <p>Farm records and field support for livestock and crop farmers in Plateau State.</p>
          <a href="https://lpresnigeria.gov.ng/">L-PRES Nigeria website <ArrowUpRight size={16} aria-hidden /></a>
        </div>
        <nav aria-label="Explore ILMS">
          <h2>Explore</h2>
          <Link href="/#features">Platform features</Link>
          <Link href="/marketplace" prefetch={false}>Marketplace</Link>
          <Link href="/#who-it-is-for">Who it’s for</Link>
          <Link href="/about">About ILMS</Link>
        </nav>
        <nav aria-label="Account and support">
          <h2>Get started</h2>
          <Link href="/register">Create a farmer account</Link>
          <Link href="/invite">Accept an invitation</Link>
          <Link href="/login">Sign in</Link>
          <Link href="/support">Account support</Link>
        </nav>
      </div>
    </footer>
  );
}
