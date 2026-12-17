import Link from "next/link";
import { LpresBrand } from "@/components/brand/lpres-brand";

export function PublicHeader({ currentPage = "home" }: { currentPage?: "home" | "about" | "marketplace" }) {
  return (
    <header className="sticky top-0 z-30 bg-[#fbfbf8] shadow-[0_1px_0_#e0e6dc]">
      <nav aria-label="Main navigation" className="mx-auto flex min-h-[72px] max-w-7xl items-center justify-between gap-2 px-4 sm:gap-5 sm:px-8">
        <Link href="/" aria-label="L-PRES ILMS home" className="inline-flex min-h-11 min-w-0 items-center">
          <LpresBrand />
        </Link>
        <div className="flex shrink-0 items-center gap-3 sm:gap-6">
          <Link href="/marketplace" aria-current={currentPage === "marketplace" ? "page" : undefined} className="inline-flex min-h-11 items-center whitespace-nowrap text-sm font-semibold text-[#244a35] hover:underline aria-[current=page]:underline aria-[current=page]:underline-offset-4">
            Marketplace
          </Link>
          <Link href="/#features" className="hidden min-h-11 items-center whitespace-nowrap text-sm font-semibold text-[#435442] hover:underline md:inline-flex">
            Features
          </Link>
          <Link href="/#who-it-is-for" className="hidden min-h-11 items-center whitespace-nowrap text-sm font-semibold text-[#435442] hover:underline lg:inline-flex">
            Who it’s for
          </Link>
          <Link href="/about" aria-current={currentPage === "about" ? "page" : undefined} className="hidden min-h-11 items-center text-sm font-semibold text-[#435442] hover:underline sm:inline-flex">
            About
          </Link>
          <Link href="/login" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-lg bg-[#244a35] px-3 text-sm font-semibold text-white hover:bg-[#173624] sm:px-5">
            Sign in
          </Link>
        </div>
      </nav>
    </header>
  );
}
