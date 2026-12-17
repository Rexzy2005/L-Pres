import { Suspense } from "react";
import { AuthShell } from "./auth-shell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<main className="min-h-dvh bg-[#f4f5ee]" />}><AuthShell>{children}</AuthShell></Suspense>;
}
