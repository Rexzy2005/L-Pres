import Image from "next/image";

export const LPRES_NAME = "L-PRES";
export const LPRES_SUBTITLE = "Integrated Livestock Management System";
export const ILMS_PRODUCT_NAME = LPRES_NAME + " " + LPRES_SUBTITLE;

export function LpresBrand({ size = 38 }: { size?: number }) {
 return <span data-ilms-brand className="inline-flex min-w-0 max-w-[23rem] items-center gap-2.5 sm:gap-3">
  <Image src="/logo/nigerian-coat-of-arms.svg" alt="Nigerian Coat of Arms" width={size} height={Math.round(size*126/148)} unoptimized className="h-auto shrink-0"/>
  <span className="grid min-w-0 gap-[2px] text-[#244a35]">
   <strong className="block text-[.93rem] font-bold leading-none tracking-[.025em] sm:text-[1.12rem]">{LPRES_NAME}</strong>
   <span className="block text-[.65rem] font-normal leading-[1.15] sm:text-xs">{LPRES_SUBTITLE}</span>
  </span>
 </span>;
}
