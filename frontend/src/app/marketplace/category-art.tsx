import Image from "next/image";
import type { Resource } from "./_catalogue";

// Static, local illustrations only. Seller photographs are not public.
export function CategoryArt({ kind, priority = false }: { kind: Resource; priority?: boolean }) {
  return (
    <Image src={"/ilms/exchange/" + kind + "-art.svg"} alt="" width={480} height={280}
      unoptimized priority={priority} className="category-art" />
  );
}
