import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, PackageOpen } from "lucide-react";
import { formattedPrice, formattedQuantity, groups, listingContext, loadProduct, marketplaceUrl, splitTitle, type MarketParams } from "../_catalogue";
import { CategoryArt } from "../category-art";
import { MarketShell } from "../market-shell";
import { RequestListing } from "../request-listing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Listing | L-PRES Marketplace" };

export default async function ListingPage({ params, searchParams }: { params: { id: string }; searchParams: MarketParams }) {
  const { product: item, unavailable } = await loadProduct(params.id);
  const { kind, page } = listingContext(searchParams);
  const group = item ? groups[item.resource] : null;
  const name = item ? splitTitle(item) : null;

  return (
    <MarketShell isDetail>
      <div className="market-product site-wrap">
        <Link href={marketplaceUrl(kind, page)} prefetch={false} className="site-link">
          <ArrowLeft size={17} aria-hidden /> Back to marketplace
        </Link>
        {item && group && name ? (
          <article>
            <figure>
              <CategoryArt kind={item.resource} priority />
              <figcaption>Category illustration, not a seller photo.</figcaption>
            </figure>
            <div>
              <p className="site-label">{group.label}{name.demo && <span className="market-demo">Demo</span>}</p>
              <h1>{name.title}</h1>
              <p className="market-price">{formattedPrice(item)}</p>
              <p>{formattedQuantity(item)}</p>
              <div className="market-buyer">
                <h2>Who can request this?</h2>
                <p>This item is for {group.buyerLabel}. You’ll review the quantity and message before sending a request.</p>
              </div>
              <RequestListing id={item.id} title={name.title} resumed={searchParams.request === "1"} buyer={group.buyer} buyerLabel={group.buyerLabel} section={group.section} />
            </div>
          </article>
        ) : (
          <div className="market-message">
            <PackageOpen size={31} aria-hidden />
            <h1>{unavailable ? "Unable to load this listing" : "Listing unavailable"}</h1>
            <p>{unavailable ? "Please try again in a moment." : "This item may have been sold or removed. Browse the marketplace for other listings."}</p>
            {unavailable && <a className="site-button" href={marketplaceUrl(kind, page, params.id)}>Try again</a>}
          </div>
        )}
      </div>
    </MarketShell>
  );
}
