import Link from "next/link";
import { Panel } from "@takemore/ui";
import { requirePurchases } from "@/lib/purchases";
import { SellerEditor } from "../../PurchaseForms";

export default async function NewSellerPage() {
  await requirePurchases();
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/purchases/sellers" className="text-sm text-accent">← Sellers</Link>
      <h1 className="text-2xl font-medium tracking-tight">New seller</h1>
      <Panel><SellerEditor /></Panel>
    </div>
  );
}
