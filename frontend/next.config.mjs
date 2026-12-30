if (process.env.VERCEL_ENV === "production" && process.env.NEXT_PUBLIC_ILMS_LIVE !== "true") {
  throw new Error("Vercel production requires NEXT_PUBLIC_ILMS_LIVE=true at build time.");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
};

export default nextConfig;

