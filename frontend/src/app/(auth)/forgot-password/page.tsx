import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function ForgotPasswordPage() {
  return (
    <div className="w-full">
      <div className="mb-7">
        <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#547253]">Account support</p>
        <h1 className="mt-3 font-serif text-3xl font-medium tracking-[-.03em] text-[#20291f] sm:text-4xl">Need help signing in?</h1>
        <p className="mt-2 text-sm leading-6 text-[#697268]">If you cannot access your account, contact the L-PRES team for help.</p>
      </div>

      <div className="space-y-2 rounded-[1.2rem] bg-[#f2f4ee] p-3">
        <a href="https://lpresnigeria.gov.ng/" className="flex min-h-12 items-center gap-3 rounded-xl bg-white px-3.5 py-3 font-semibold text-[#344536]">Find L-PRES contact information</a>
      </div>

      <Link href="/login" className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#244b35] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#193d2b]"><ArrowLeft size={15} /> Back to sign in</Link>
    </div>
  );
}
