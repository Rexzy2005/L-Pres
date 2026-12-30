import { MarketShell } from "./market-shell";

export default function MarketplaceLoading() {
  return (
    <MarketShell>
      <div className="site-wrap market-results">
        <p role="status">Loading available listings…</p>
        <div className="market-items market-loading" aria-hidden="true">
          <span /><span /><span />
        </div>
      </div>
    </MarketShell>
  );
}
