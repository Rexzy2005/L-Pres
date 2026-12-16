import Link from "next/link";
import { LpresBrand } from "@/components/brand/lpres-brand";

export function PublicFooter() {
  return (
    <footer className="bg-[#e9eee5] px-5 py-10 sm:px-8 sm:py-12">
      <div className="mx-auto grid max-w-7xl gap-7 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Link href="/" aria-label="L-PRES ILMS home" className="inline-flex min-h-11 items-center">
            <LpresBrand size={34} />
          </Link>
          <p className="mt-3 max-w-xs text-sm leading-6 text-[#465747]">
            Livestock records, farmer services and institutional coordination in one place.
          </p>
        </div>
        <nav aria-label="Explore ILMS" className="flex flex-col items-start text-sm text-[#465747]">
          <h2 className="font-sans font-semibold text-[#244a35]">Explore</h2>
          <Link href="/#features" className="inline-flex min-h-11 items-center hover:underline">Platform features</Link>
          <Link href="/#who-it-is-for" className="inline-flex min-h-11 items-center hover:underline">Who it’s for</Link>
          <Link href="/about" className="inline-flex min-h-11 items-center hover:underline">About ILMS</Link>
        </nav>
        <nav aria-label="Account and external resources" className="flex flex-col items-start text-sm text-[#465747]">
          <h2 className="font-sans font-semibold text-[#244a35]">Get started</h2>
          <Link href="/register" className="inline-flex min-h-11 items-center hover:underline">Create a farmer account</Link>
          <Link href="/login" className="inline-flex min-h-11 items-center hover:underline">Sign in</Link>
          <a href="https://lpresnigeria.gov.ng/" className="inline-flex min-h-11 items-center hover:underline">L-PRES Nigeria website</a>
        </nav>
      </div>
      <p className="mx-auto mt-6 max-w-7xl text-xs leading-relaxed text-[#465747]">
        <a className="min-h-11 underline" href="https://commons.wikimedia.org/wiki/File:Coat_of_arms_of_Nigeria.svg">Coat of Arms artwork: Lumia1234 and contributors</a>,{" "}
        <a className="underline" href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a> (resized).
      </p>
    </footer>
  );
}
