"use client";

import { LayoutGrid, List } from "lucide-react";
import { useState, type ReactNode } from "react";

// Children remain server-rendered. Switching layout does not re-fetch listings or reset an open request.
export function CatalogueView({ children, filters, hasItems }: {
  children: ReactNode;
  filters: ReactNode;
  hasItems: boolean;
}) {
  const [grid, setGrid] = useState(true);
  return (
    <section className="site-wrap market-results" id="listings" aria-labelledby="listings-title" data-view={grid ? "grid" : "list"}>
      <div className="market-toolbar">
        {filters}
        {hasItems && (
          <div className="market-views" role="group" aria-label="Listing layout">
            <button type="button" title="Grid view" aria-label="Grid view" aria-pressed={grid} onClick={() => setGrid(true)}>
              <LayoutGrid size={19} aria-hidden />
            </button>
            <button type="button" title="List view" aria-label="List view" aria-pressed={!grid} onClick={() => setGrid(false)}>
              <List size={21} aria-hidden />
            </button>
          </div>
        )}
      </div>
      {children}
    </section>
  );
}
