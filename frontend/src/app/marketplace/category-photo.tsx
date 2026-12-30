import Image from "next/image";
import type { Resource } from "./_catalogue";

// Only these local category examples may be shown publicly. They are not seller uploads.
const photos = {
  feed: { file: "hay.jpg", height: 720, alt: "Round bales of hay in a harvested field" },
  manure: { file: "soil.jpg", height: 720, alt: "Hands sifting soil in a garden bed" },
  livestock: { file: "grazing.jpg", height: 640, alt: "Cattle and goats grazing on Nigerian farmland" },
};

export function CategoryPhoto({ kind, priority = false, decorative = false }: {
  kind: Resource;
  priority?: boolean;
  decorative?: boolean;
}) {
  const photo = photos[kind];
  return (
    <Image src={"/ilms/exchange/" + photo.file} alt={decorative ? "" : photo.alt} width={960} height={photo.height}
      unoptimized priority={priority} className="category-photo" />
  );
}
