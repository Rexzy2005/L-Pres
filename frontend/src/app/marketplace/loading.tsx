import { PublicHeader } from "@/components/layout/public-header";

export default function MarketplaceLoading() {
  return (
    <div className="min-h-screen bg-[#fbfbf8] text-[#20291f]">
      <PublicHeader currentPage="marketplace" />
      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="text-5xl tracking-tight text-[#1c3d28] sm:text-7xl">Marketplace</h1>
        <p role="status" className="mt-4 text-[#435442]">Loading available listings…</p>
        <div aria-hidden="true" className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((key) => <div key={key} className="aspect-[16/9] rounded-xl bg-[#e9eee4] motion-safe:animate-pulse" />)}
        </div>
      </main>
    </div>
  );
}
