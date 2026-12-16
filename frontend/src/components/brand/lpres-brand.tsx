import Image from "next/image";

export const ILMS_PRODUCT_NAME = "L-PRES Integrated Livestock Management System (ILMS)";

export function LpresBrand({ size = 38 }: { size?: number }) {
  return (
    <span className="inline-flex min-w-0 max-w-[23rem] items-center gap-2.5 sm:gap-3">
      <Image
        src="/logo/nigerian-coat-of-arms.svg"
        alt="Nigerian Coat of Arms"
        width={size}
        height={Math.round(size * 126 / 148)}
        unoptimized
        className="h-auto shrink-0"
      />
      <span className="text-[.71rem] font-semibold leading-[1.18] text-[#244a35] sm:text-sm">
        {ILMS_PRODUCT_NAME}
      </span>
    </span>
  );
}
