import Link from "next/link";
import { PublicHeader } from "@/components/layout/public-header";
import { PublicFooter } from "@/components/layout/public-footer";

export const metadata = { title: "Account support | L-PRES ILMS" };

const link = "font-semibold text-[#244b35] underline underline-offset-4 focus-visible:outline-2";
const heading = "mb-1 text-lg font-semibold text-[#244b35]";

export default function SupportPage() {
  const phone = process.env.ILMS_SUPPORT_PHONE;
  return (
    <div className="public-site">
      <PublicHeader currentPage="support" />
      <main className="mx-auto grid max-w-2xl gap-6 px-5 py-8 leading-7 text-[#405341] sm:py-12">
      <header>
        <p className="text-sm font-semibold">L-PRES ILMS</p>
        <h1 className="mt-2 text-3xl font-semibold text-[#244b35]">Account support</h1>
      </header>
      <section>
        <h2 className={heading}>Lost your phone or changed your number?</h2>
        <p>If your phone is missing, ask your mobile provider to block the SIM. Contact L-PRES to report the loss or ask how to verify your identity before changing your registered number.</p>
      </section>
      <section>
        <h2 className={heading}>Forgot your password?</h2>
        <p>If you still have your registered number, <Link className={link} href="/forgot-password">request a verification code</Link>. If it does not arrive, check the number and your signal. If codes are unavailable, contact L-PRES for help.</p>
      </section>
      <section>
        <h2 className={heading}>Need to access or correct a record?</h2>
        <p>Tell L-PRES which type of record you want to review and what needs correcting. For a privacy concern, explain what happened. Ask how to provide any required evidence securely before sending documents.</p>
      </section>
      <section className="grid gap-2 bg-[#f3f6ef] p-5">
        <h2 className={heading}>Contact L-PRES</h2>
        {phone && /^\+[1-9][0-9]{7,14}$/.test(phone) ? (
          <a className={link} href={`tel:${phone}`}>Call {phone}</a>
        ) : (
          <p>No direct support number is listed here. Ask your extension officer for the right contact or visit the <a className={link} href="https://lpresnigeria.gov.ng/" referrerPolicy="no-referrer">L-PRES website</a>.</p>
        )}
        <p>Never share your password or verification code. This page does not submit a request.</p>
      </section>
      <Link className={link} href="/login">Back to sign in</Link>
      </main>
      <PublicFooter />
    </div>
  );
}
