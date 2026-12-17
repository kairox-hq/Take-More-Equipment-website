import type { Metadata } from "next";
import Link from "next/link";
import { OpsInstallGuide } from "@/components/OpsInstall";

export const metadata: Metadata = { title: "Install OPS · Take More" };

export default function InstallPage() {
  return (
    <main className="ops-viewport flex items-center justify-center px-5 py-8">
      <div className="w-full max-w-lg space-y-5">
        <header>
          <p className="mb-2 text-xs uppercase tracking-wider text-accent">Take More</p>
          <h1 className="text-2xl font-medium tracking-tight sm:text-3xl">Install OPS</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Add OPS to your phone or computer and open it with your staff account.
          </p>
        </header>

        <OpsInstallGuide>
          <div className="space-y-4 rounded-2xl border border-border bg-card p-4 text-sm leading-relaxed">
            <section>
              <h2 className="mb-1 font-medium">iPhone or iPad</h2>
              <ol className="list-decimal space-y-1 pl-5 text-white/80">
                <li>Open this page in Safari and tap <strong>Share</strong>.</li>
                <li>Choose <strong>Add to Home Screen</strong>.</li>
                <li>Turn on <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
              </ol>
            </section>
            <section className="border-t border-border pt-4">
              <h2 className="mb-1 font-medium">Android</h2>
              <ol className="list-decimal space-y-1 pl-5 text-white/80">
                <li>Open this page in Chrome and tap the three-dot menu.</li>
                <li>Choose <strong>Install and create shortcut</strong> or <strong>Add to home screen</strong>, then <strong>Install</strong>.</li>
              </ol>
            </section>
            <section className="border-t border-border pt-4">
              <h2 className="mb-1 font-medium">Computer</h2>
              <ol className="list-decimal space-y-1 pl-5 text-white/80">
                <li>Open this page in Chrome and click the install icon in the address bar if you see it.</li>
                <li>From the three-dot menu, you can also choose <strong>Cast, save, and share</strong>, then <strong>Install page as app</strong>.</li>
              </ol>
            </section>
          </div>
          <p className="text-sm leading-relaxed text-muted">
            Opening from WhatsApp or another app? Use its menu to open this page in Safari or Chrome first.
          </p>
        </OpsInstallGuide>

        <Link href="/" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">
          Open OPS
        </Link>
      </div>
    </main>
  );
}
