import type { Metadata } from "next";
import { Newsreader, Source_Sans_3 } from "next/font/google";
import { ILMS_PRODUCT_NAME } from "@/components/brand/lpres-brand";
import { BackToTop } from "@/components/layout/back-to-top";
import { Providers } from "@/app/providers";
import "./globals.css";

const sourceSans = Source_Sans_3({
  subsets: ["latin"],
  variable: "--font-jari-sans",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-jari-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: ILMS_PRODUCT_NAME,
  description:
    "The integrated livestock management system for farm records, animal health, tracking, agricultural exchange and extension in Plateau State.",
  icons: {
    icon: { url: "/logo/nigerian-coat-of-arms.svg", type: "image/svg+xml" },
    shortcut: { url: "/logo/nigerian-coat-of-arms.svg", type: "image/svg+xml" },
    apple: { url: "/logo/nigerian-coat-of-arms.svg", type: "image/svg+xml" },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={`${sourceSans.variable} ${newsreader.variable}`}>
        <Providers>
          {children}
          <BackToTop />
        </Providers>
      </body>
    </html>
  );
}
