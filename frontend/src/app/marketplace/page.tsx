import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, PackageOpen, Sprout } from "lucide-react";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { catalogue, formattedPrice, formattedQuantity, groups, kindSchema, splitTitle, type Resource } from "./_catalogue";
import { RequestListing } from "./request-listing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Marketplace | L-PRES",
  description: "Browse feed, processed manure and available livestock on L-PRES.",
};

function url(kind?: Resource, page = 1) {
  const query = new URLSearchParams();
  if (kind) query.set("category", kind);
  if (page > 1) query.set("page", String(page));
  return "/marketplace" + (query.size ? "?" + query : "");
}

export default async function MarketplacePage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const kind = kindSchema.safeParse(searchParams.category).data;
  const requestedPage = typeof searchParams.page === "string" && /^\d{1,3}$/.test(searchParams.page) ? Number(searchParams.page) : 1;
  const page = Math.min(201, Math.max(1, requestedPage));
  const data = await catalogue(kind, page);

  return (
    <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
      <a href="#listings" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:p-3">Skip to listings</a>
      <PublicHeader currentPage="marketplace" />
      <main>
        <section className="bg-[#e9eee4] px-5 pb-12 pt-10 sm:px-8 sm:pb-16 sm:pt-14">
          <div className="mx-auto grid max-w-7xl gap-8 md:grid-cols-[1.1fr_.9fr] md:items-end">
            <div>
              <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[.14em] text-[#4d644b]"><Sprout size={16} aria-hidden="true" /> L-PRES resource exchange</p>
              <h1 className="mt-3 text-5xl leading-[.98] tracking-tight text-[#1c3d28] sm:text-7xl">Marketplace</h1>
              <p className="mt-4 max-w-md text-base leading-7 text-[#435442] sm:text-lg">Browse feed, processed manure and livestock available in Plateau State.</p>
            </div>
            <div className="relative hidden aspect-[9/2] overflow-hidden rounded-2xl md:block" aria-hidden="true">
              <Image src="/images/hero/herd.webp" alt="" fill sizes="(min-width: 768px) 40vw, 1px" className="object-cover object-[50%_58%]" />
            </div>
          </div>
        </section>

        <section id="listings" aria-labelledby="listings-title" className="mx-auto min-h-72 max-w-7xl scroll-mt-24 px-5 pb-14 pt-8 sm:px-8 sm:pb-20">
          <div className="mb-7 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <h2 id="listings-title" className="text-3xl tracking-tight text-[#1c3d28] sm:text-4xl">Available listings</h2>
            <nav aria-label="Filter listings by category" className="flex max-w-full flex-wrap gap-1.5">
              {([undefined, ...kindSchema.options] as (Resource | undefined)[]).map((option) => (
                <Link key={option ?? "all"} href={url(option)} aria-current={kind === option ? "page" : undefined}
                  className={"inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-semibold sm:px-4 " +
                    (kind === option ? "bg-[#244a35] text-white" : "bg-[#edf0e9] text-[#314d37] hover:bg-[#dee8da]")}>
                  {option ? groups[option].label : "All items"}
                </Link>
              ))}
            </nav>
          </div>
          {data === null ? (
            <div className="rounded-2xl bg-[#eef1eb] px-5 py-9 text-center">
              <h3 className="text-2xl text-[#1c3d28]">Listings are temporarily unavailable</h3>
              <p className="mt-2 text-[#435442]">Refresh the page to try again.</p>
            </div>
          ) : data.items.length === 0 ? (
            <div className="rounded-2xl bg-[#eef1eb] px-5 py-9 text-center">
              <PackageOpen className="mx-auto text-[#547253]" aria-hidden="true" />
              <h3 className="mt-3 text-2xl text-[#1c3d28]">No listings here yet</h3>
              <p className="mt-2 text-[#435442]">{kind ? "Try another category or check back later." : "Check back for new listings."}</p>
            </div>
          ) : (
            <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {data.items.map((item) => {
                const group = groups[item.resource];
                const { title, demo } = splitTitle(item);
                return (
                  <li key={item.id} className="min-w-0">
                    <article>
                      <div className="relative isolate aspect-[16/9] overflow-hidden rounded-xl bg-[#e5ebe0]">
                        <Image src={group.image} alt="" fill sizes="(min-width: 1024px) 30vw, (min-width: 640px) 46vw, 90vw"
                          className="object-cover opacity-90" />
                        <div className="absolute left-3 top-3 flex gap-2">
                          <span className="rounded-full bg-[#fbfbf8] px-3 py-1 text-xs font-bold text-[#244a35]">{group.label}</span>
                          {demo && <span className="rounded-full bg-[#f4e8ca] px-3 py-1 text-xs font-bold text-[#54421a]">Demo</span>}
                        </div>
                        <span className="absolute bottom-2 right-2 rounded bg-[#173624]/90 px-1.5 py-0.5 text-xs text-white">Category image</span>
                      </div>
                      <div className="grid gap-2 px-0.5 pt-3">
                        <h3 className="break-words text-2xl leading-tight tracking-tight text-[#1c3d28]"><Link href={"/marketplace/" + item.id} className="hover:underline">{title}</Link></h3>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm text-[#435442]">
                          <p>{formattedQuantity(item)}</p>
                          <p className="text-base font-bold text-[#244a35]">{formattedPrice(item)}</p>
                        </div>
                        <RequestListing id={item.id} title={title} buyer={group.buyer} buyerLabel={group.buyerLabel} section={group.section} />
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}

          {(page > 1 || data?.has_more) && (
            <nav aria-label="Listing pages" className="mt-10 flex flex-wrap justify-between gap-4">
              {page > 1 && <Link href={url(kind, page - 1)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#244a35] hover:underline"><ArrowLeft size={16} aria-hidden="true" /> Previous</Link>}
              {data?.has_more && <Link href={url(kind, page + 1)} className="ml-auto inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#244a35] hover:underline">Next <ArrowRight size={16} aria-hidden="true" /></Link>}
            </nav>
          )}
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
