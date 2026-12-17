import Link from "next/link";
import { NewPurchaseLink } from "./PurchaseForms";
import PurchasesBrowser from "./PurchasesBrowser";
import { listPurchases, requirePurchases } from "@/lib/purchases";
import { purchaseLink } from "@/lib/purchase-types";

export const dynamic = "force-dynamic";

export default async function PurchasesPage() {
  const client = await requirePurchases();
  const rows = await listPurchases(client, { query: "", from: null, to: null });
  return (
    <div className="max-w-5xl space-y-5">
      <header className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">Purchases</h1>
          <p className="text-sm text-muted">Stock bought from private sellers</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={purchaseLink} href="/purchases/sellers">Sellers</Link>
          <NewPurchaseLink />
        </div>
      </header>
      <PurchasesBrowser initial={rows} />
    </div>
  );
}
