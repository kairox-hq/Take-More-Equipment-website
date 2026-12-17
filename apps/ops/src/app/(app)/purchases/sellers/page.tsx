import Link from "next/link";
import { Panel } from "@takemore/ui";
import { requirePurchases } from "@/lib/purchases";
import { SellerSearch } from "../PurchaseForms";

export default async function SellersPage() {
  await requirePurchases();
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/purchases" className="text-sm text-accent">← Purchases</Link>
      <h1 className="text-2xl font-medium tracking-tight">Sellers</h1>
      <Panel><SellerSearch /></Panel>
    </div>
  );
}
