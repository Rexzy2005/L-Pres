import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PublicFooter } from "@/components/layout/public-footer";
import { PublicHeader } from "@/components/layout/public-header";
import { formattedPrice, formattedQuantity, groups, loadProduct, splitTitle } from "../_catalogue";
import { RequestListing } from "../request-listing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Listing | L-PRES Marketplace" };

export default async function ListingPage({ params, searchParams }: { params: { id: string }; searchParams: Record<string, string | string[] | undefined> }) {
  const { product: item, unavailable } = await loadProduct(params.id);
  const group = item ? groups[item.resource] : null;
  const name = item ? splitTitle(item) : null;

  return (
    <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
      <PublicHeader currentPage="marketplace" />
      <main className="mx-auto min-h-[60vh] max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <Link href="/marketplace" className="mb-6 inline-flex min-h-11 items-center gap-2 font-semibold text-[#244a35] hover:underline">
          <ArrowLeft size={16} aria-hidden="true" /> Back to marketplace
        </Link>
        {item && group && name ? (
          <article className="grid items-start gap-6 lg:grid-cols-[1fr_0.85fr] lg:gap-14">
            <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-[#e9eee4]">
              <Image src={group.image} alt="" fill sizes="(min-width: 1024px) 53vw, 95vw" className="object-cover" />
              <span className="absolute bottom-2 right-2 rounded bg-[#173624]/90 px-1.5 py-0.5 text-xs text-white">Category image</span>
            </div>
            <div className="space-y-4">
              <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#4d644b]">
                {group.label}{name.demo && <span className="rounded-full bg-[#f4e8ca] px-3 py-1 text-xs font-bold text-[#54421a]">Demo</span>}
              </p>
              <h1 className="break-words text-4xl leading-tight tracking-tight text-[#1c3d28] sm:text-5xl">{name.title}</h1>
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
                <p className="text-lg font-bold text-[#244a35]">{formattedPrice(item)}</p>
                <p className="text-[#435442]">{formattedQuantity(item)}</p>
              </div>
              <RequestListing id={item.id} title={name.title} resumed={searchParams.request === "1"} buyer={group.buyer} buyerLabel={group.buyerLabel} section={group.section} />
            </div>
          </article>
        ) : (
          <>
            <h1 className="text-4xl tracking-tight text-[#1c3d28]">{unavailable ? "Unable to load this listing" : "Listing unavailable"}</h1>
            <p className="mt-3 text-[#435442]">{unavailable ? "Refresh the page to try again." : "This item may have been sold or removed. Browse the marketplace for other listings."}</p>
          </>
        )}
      </main>
      <PublicFooter />
    </div>
  );
}
