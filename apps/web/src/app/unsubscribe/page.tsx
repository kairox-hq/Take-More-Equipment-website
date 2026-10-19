import type { Metadata } from "next";
import Link from "next/link";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { redirect } from "next/navigation";
import { site } from "@/data/site";
import { unsubscribeByToken } from "./actions";

/**
 * The opt-out, and it has to be this easy.
 *
 * POPIA s69 requires an opt-out in every marketing message and that it be
 * honoured; Gmail and Yahoo require one-click unsubscribe (RFC 8058) from bulk
 * senders. Both are satisfied by a link that needs no account, no login and no
 * "are you sure" — the token in the URL is the whole authorisation.
 *
 * Note what is NOT in the URL: an email address. A link like this travels
 * through mail clients, link-scanners and referrer headers, and an address in a
 * query string is an address you have published.
 */

export const metadata: Metadata = {
  title: "Unsubscribe",
  robots: { index: false, follow: false },
};

// The token makes every visit unique, so there is nothing worth caching, and a
// cached "done" page shown to the next person would be actively wrong.
export const dynamic = "force-dynamic";

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; done?: string }>;
}) {
  const { token, done: doneFlag } = await searchParams;
  const done = doneFlag === "1";
  const canAsk = !done && !!token && /^[0-9a-f-]{36}$/i.test(token);

  async function confirm() {
    "use server";
    const ok = token ? await unsubscribeByToken(token) : false;
    redirect(ok ? "/unsubscribe?done=1" : "/unsubscribe");
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar variant="solid" />

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 md:px-12 py-16 md:py-28">
        <div className="max-w-xl">
          <div className="flex items-center space-x-3 mb-4">
            <div className="w-5 h-1 rounded-full bg-accent" />
            <span className="text-accent uppercase text-xs tracking-wider font-normal">
              {done ? "Done" : "Unsubscribe"}
            </span>
          </div>

          {done ? (
            <>
              <h1 className="text-3xl md:text-5xl font-medium tracking-tighter leading-[1.1] mb-6">
                You are off the list.
              </h1>
              <p className="text-muted font-light text-sm md:text-base leading-relaxed mb-4">
                We will not send you any more equipment updates. It takes effect
                immediately — nothing further is queued.
              </p>
              <p className="text-muted font-light text-sm leading-relaxed">
                If you are in the middle of buying something from us, that conversation
                carries on as normal. This only stops the marketing.
              </p>
            </>
          ) : canAsk ? (
            <>
              <h1 className="text-3xl md:text-5xl font-medium tracking-tighter leading-[1.1] mb-6">
                Stop the equipment updates?
              </h1>
              <p className="text-muted font-light text-sm md:text-base leading-relaxed mb-8">
                Press the button and we will not email you about stock again. It
                takes effect immediately. If you are in the middle of buying
                something from us, that conversation carries on as normal.
              </p>
              <form action={confirm}>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 bg-accent text-background rounded-full px-6 py-3 text-sm font-medium hover:opacity-90 transition-opacity"
                >
                  Unsubscribe me
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="text-3xl md:text-5xl font-medium tracking-tighter leading-[1.1] mb-6">
                That link is not valid.
              </h1>
              <p className="text-muted font-light text-sm md:text-base leading-relaxed mb-4">
                It may have been cut in half by your email app — they sometimes wrap long
                links. Try opening it again from the original message.
              </p>
              <p className="text-muted font-light text-sm leading-relaxed">
                Or just reply to any message from us, or WhatsApp {site.phone}, and we
                will take you off by hand. Either works.
              </p>
            </>
          )}

          <Link
            href="/"
            className="inline-flex items-center gap-3 mt-10 text-sm font-light hover:text-accent transition-colors pb-2 border-b border-white/10 hover:border-accent"
          >
            <span>Back to the stock</span>
            <iconify-icon icon="solar:arrow-right-linear" width="16" height="16"></iconify-icon>
          </Link>
        </div>
      </main>

      <Footer />
    </div>
  );
}
