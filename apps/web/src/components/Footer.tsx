import Link from "next/link";
import { posts } from "@/data/posts";
import { site } from "@/data/site";

const opsOrigin = "https://takemore-ops.vercel.app";
const footerLink = "inline-flex min-h-8 items-center hover:text-white transition-colors";

export default function Footer() {
  return (
    <footer className="mx-auto w-full max-w-[1440px] border-t border-border px-6 py-6 text-sm text-muted md:px-12">
      <link rel="preconnect" href={opsOrigin} />
      <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link href="/#catalogue" className={footerLink}>
          Stock
        </Link>
        <Link href="/conditions" className={footerLink}>
          Condition &amp; Inspection
        </Link>
        <Link href="/delivery" className={footerLink}>
          Delivery
        </Link>
        <Link href="/payment-options" className={footerLink}>Ways to Pay</Link>
        <Link href="/about" className={footerLink}>
          About
        </Link>
        {/* A nav link to an empty page is worse than no link. */}
        {posts.length > 0 && (
          <Link href="/blog" className={footerLink}>
            Journal
          </Link>
        )}
        <Link href="/wanted" className={footerLink}>
          Wanted
        </Link>
        {/* Reachable from every page, not only from the forms that link to it —
            POPIA s18 is about the person being able to find out what you hold,
            which is not satisfied by a link they only see once. */}
        <Link href="/before-you-buy" className={footerLink}>Before you buy</Link>
        <Link href="/privacy" className={footerLink}>
          Privacy
        </Link>
        <a
          href={`${opsOrigin}/login`}
          className="inline-flex min-h-10 items-center whitespace-nowrap font-medium text-sky-300 transition-colors hover:text-sky-100 lg:ml-auto"
        >
          Staff Login
        </a>
      </nav>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-8 gap-y-2 border-t border-border pt-4 text-xs leading-relaxed">
        <p className="flex flex-wrap gap-x-3 gap-y-1">
          <span>&copy;&nbsp;{new Date().getFullYear()}&nbsp;{site.legalName}</span>
          <span>{site.address}</span>
        </p>
        <a href={`mailto:${site.email}`} className="break-all transition-colors hover:text-white">
          {site.email}
        </a>
      </div>
    </footer>
  );
}
