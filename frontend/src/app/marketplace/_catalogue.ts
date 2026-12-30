import "server-only";
import { z } from "zod";

export const pageSize = 18;
export const groups = {
  feed: { label: "Feed", buyer: "livestock-farmer", buyerLabel: "livestock farmers", section: "exchange" },
  manure: { label: "Manure", buyer: "crop-farmer", buyerLabel: "crop farmers", section: "exchange" },
  livestock: { label: "Livestock", buyer: "market-partner", buyerLabel: "approved market partners", section: "market" },
} as const;

export const kindSchema = z.enum(["feed", "manure", "livestock"]);
export type Resource = z.infer<typeof kindSchema>;
export type MarketParams = Record<string, string | string[] | undefined>;

// The API accepts offsets through 3,600. Never render a Next link back to the same page.
export const lastPage = Math.floor(3600 / pageSize) + 1;

export function listingContext(params: MarketParams) {
  const kind = kindSchema.safeParse(params.category).data;
  const requested = typeof params.page === "string" && /^\d{1,3}$/.test(params.page) ? Number(params.page) : 1;
  return { kind, page: Math.min(lastPage, Math.max(1, requested)) };
}

// Rebuild only known catalogue filters. Never forward arbitrary URLs or the resume hint.
export function marketplaceUrl(kind?: Resource, page = 1, listingId?: string) {
  const query = new URLSearchParams();
  if (kind) query.set("category", kind);
  if (page > 1) query.set("page", String(page));
  return "/marketplace" + (listingId ? "/" + listingId : "") + (query.size ? "?" + query : "");
}
const numeric = z.union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)]).pipe(z.coerce.number().finite().nonnegative());
const productSchema = z.object({
  id: z.string().uuid(), title: z.string().max(150), resource: kindSchema,
  unit: z.enum(["kg", "bags", "bales", "tonnes", "head"]),
  available: numeric, asking_price: numeric.nullable(),
});
export type Product = z.infer<typeof productSchema>;
const catalogueSchema = z.object({ items: z.array(productSchema).max(pageSize), has_more: z.boolean() });
export const validListing = (id: string) => z.string().uuid().safeParse(id).success;
const money = new Intl.NumberFormat("en-NG", {
  style: "currency", currency: "NGN", minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const quantity = new Intl.NumberFormat("en-NG", { maximumFractionDigits: 2 });
const perUnit = { kg: "kg", bags: "bag", bales: "bale", tonnes: "tonne", head: "head" } as const;
export const formattedPrice = (item: Product) => item.asking_price === null
  ? "Ask for price" : money.format(item.asking_price) + " / " + perUnit[item.unit];
export const formattedQuantity = (item: Product) => quantity.format(item.available) + " " + (item.available === 1 ? perUnit[item.unit] : item.unit) + " available";
export const splitTitle = (item: Product) => ({
  title: item.title.replace(/\s*\[demo\]$/i, ""),
  demo: /\s*\[demo\]$/i.test(item.title),
});

async function load(path: string) {
  if (process.env.NEXT_PUBLIC_ILMS_LIVE !== "true") return null;
  const api = process.env.VERCEL !== "1" && process.env.LPRES_CI_LIVE === "1"
    ? "http://127.0.0.1:8011/api/v1/ilms" : "https://lpres-ilms-api.onrender.com/api/v1/ilms";
  try {
    return await fetch(api + "/public/marketplace" + path, {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000), headers: { Accept: "application/json" },
    });
  } catch {
    return null;
  }
}

export async function catalogue(kind: Resource | undefined, page: number) {
  const query = new URLSearchParams({ limit: String(pageSize), offset: String((page - 1) * pageSize) });
  if (kind) query.set("resource", kind);
  const response = await load("?" + query);
  if (!response?.ok) return null;
  try { return catalogueSchema.safeParse(await response.json()).data ?? null; }
  catch { return null; }
}

export async function loadProduct(id: string) {
  if (!validListing(id)) return { product: null, unavailable: false };
  const response = await load("/" + id);
  if (!response?.ok) return { product: null, unavailable: response?.status !== 404 };
  try {
    const parsed = productSchema.safeParse(await response.json());
    return { product: parsed.data ?? null, unavailable: !parsed.success };
  } catch {
    return { product: null, unavailable: true };
  }
}
