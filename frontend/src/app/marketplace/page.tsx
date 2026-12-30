import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, Boxes, Camera, Leaf, PackageOpen, RefreshCw, Sprout, Tractor, Wheat } from "lucide-react";
import { catalogue, formattedPrice, formattedQuantity, groups, kindSchema, lastPage, listingContext, marketplaceUrl, splitTitle, type MarketParams } from "./_catalogue";
import { CatalogueView } from "./catalogue-view";
import { CategoryPhoto } from "./category-photo";
import { MarketShell } from "./market-shell";
import { RequestListing } from "./request-listing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Marketplace | L-PRES",
  description: "Browse feed, processed manure and available livestock on L-PRES.",
};

const icons = { feed: Wheat, manure: Sprout, livestock: Tractor };

export default async function MarketplacePage({ searchParams }: { searchParams: MarketParams }) {
  const { kind, page } = listingContext(searchParams);
  const data = await catalogue(kind, page);
  const paginated = page > 1 || data?.has_more;
  const filters = (
    <nav className="market-filters" aria-label="Filter listings by category">
      <Link href="/marketplace" prefetch={false} aria-current={!kind ? "page" : undefined}>
        <Boxes size={19} aria-hidden /> All items
      </Link>
      {kindSchema.options.map(option => {
        const Icon = icons[option];
        return (
          <Link key={option} href={marketplaceUrl(option)} prefetch={false} aria-current={kind === option ? "page" : undefined}>
            <Icon size={19} aria-hidden /> {groups[option].label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <MarketShell>
      <CatalogueView filters={filters} hasItems={Boolean(data?.items.length)}>
        <div className="market-results-heading">
          <h2 id="listings-title">{kind ? groups[kind].label + " listings" : "Available listings"}</h2>
          {data && data.items.length > 0 && <p>{paginated && `Page ${page} · `}{data.items.length} {data.items.length === 1 ? "item" : "items"}{paginated && " on this page"}</p>}
        </div>
        {data === null ? (
          <div className="market-message" role="status">
            <RefreshCw aria-hidden size={26} />
            <h3>Listings are temporarily unavailable</h3>
            <p>We couldn’t load the marketplace. Try again to see what’s available.</p>
            <a href={marketplaceUrl(kind, page)} className="site-button">Try again</a>
          </div>
        ) : data.items.length === 0 ? (
          <div className="market-message">
            <PackageOpen aria-hidden size={30} />
            <h3>No listings here yet</h3>
            <p>{kind || page > 1 ? "Browse all items or check this category again later." : "Check back when a farmer has published a listing."}</p>
            {kind || page > 1 ? <Link className="site-button" href="/marketplace">Browse all items</Link> :
              <Link className="site-link" href="/#who-it-is-for">Learn how to join <ArrowRight size={18} aria-hidden /></Link>}
          </div>
        ) : (
          <ul className="market-items">
            {data.items.map(item => {
              const group = groups[item.resource];
              const { title, demo } = splitTitle(item);
              return (
                <li key={item.id}>
                  <article>
                    <figure className="market-photo">
                      <CategoryPhoto kind={item.resource} />
                      <figcaption><Camera size={15} aria-hidden />Category photo</figcaption>
                    </figure>
                    <div className="market-info">
                      <p className="site-label">{group.label}{demo && <span className="market-demo">Demo</span>}</p>
                      <h3><Link prefetch={false} href={marketplaceUrl(kind, page, item.id)}>{title}<ArrowUpRight size={20} aria-hidden /></Link></h3>
                      <p>{formattedQuantity(item)}</p>
                    </div>
                    <p className="market-price">{formattedPrice(item)}</p>
                    <RequestListing id={item.id} title={title} buyer={group.buyer} buyerLabel={group.buyerLabel} section={group.section} />
                  </article>
                </li>
              );
            })}
          </ul>
        )}
        {(page > 1 || (data?.has_more && page < lastPage)) && (
          <nav className="market-pages" aria-label="Listing pages">
            {page > 1 && <Link href={marketplaceUrl(kind, page - 1)} className="site-link"><ArrowLeft size={18} aria-hidden /> Previous</Link>}
            {data?.has_more && page < lastPage && <Link href={marketplaceUrl(kind, page + 1)} className="site-link">Next <ArrowRight size={18} aria-hidden /></Link>}
          </nav>
        )}
        {data?.has_more && page === lastPage && <p>End of the public browsing range. Choose a category to narrow the results.</p>}
      </CatalogueView>
      <aside className="market-guidance site-wrap" aria-labelledby="buying-help">
        <div><Leaf size={23} aria-hidden /><h2 id="buying-help">Making a request</h2></div>
        <p>Browse without an account. Sign in to review a request before sending it. Category photos are examples, not photos of the items for sale.</p>
        <Link className="site-link" href="/#who-it-is-for">Check eligibility <ArrowRight size={17} aria-hidden /></Link>
      </aside>
    </MarketShell>
  );
}
