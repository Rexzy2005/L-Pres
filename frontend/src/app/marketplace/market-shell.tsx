import Image from "next/image";
import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import "./marketplace.css";

export function MarketShell({ children, isDetail = false }: { children: ReactNode; isDetail?: boolean }) {
  return (
    <div className="public-site public-market">
      <a href="#market-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <PublicHeader currentPage="marketplace" />
      <main id="market-content" tabIndex={-1}>
        {!isDetail && (
          <div className="market-mast site-wrap">
            <div>
              <p className="site-label"><MapPin size={16} aria-hidden />Plateau State, Nigeria</p>
              <h1>Marketplace</h1>
              <p>Find animal feed, processed manure and livestock from farms across the Plateau.</p>
            </div>
            <Image priority unoptimized src="/ilms/exchange/plateau-market.svg" width={900} height={360} alt="" />
          </div>
        )}
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}
