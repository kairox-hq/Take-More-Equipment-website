import Link from "next/link";
import { notFound } from "next/navigation";
import { Panel } from "@takemore/ui";
import { requirePurchases, uuid } from "@/lib/purchases";
import { purchaseDate } from "@/lib/purchase-types";
import PurchaseHistory from "../../PurchaseHistory";
import { NewPurchaseLink, SellerEditor } from "../../PurchaseForms";

export default async function SellerPage({ params }: { params: Promise<{ id: string }> }) {
  const client = await requirePurchases();
  const { id } = await params;
  if (!uuid(id)) notFound();
  const [seller, purchases, history] = await Promise.all([
    client.from("purchase_sellers").select("*").eq("id", id).maybeSingle(),
    client.from("purchases").select("id, purchase_number, purchased_at, void_reason")
      .eq("seller_id", id).order("purchased_at", { ascending: false }).limit(100),
    client.from("purchase_audit").select("*").eq("seller_id", id).eq("entity", "purchase_sellers")
      .order("happened_at", { ascending: false }).limit(50),
  ]);
  if (seller.error || purchases.error || history.error) throw new Error("Could not open this seller.");
  if (!seller.data) notFound();
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/purchases/sellers" className="text-sm text-accent">← Sellers</Link>
      <header className="flex justify-between items-center gap-3">
        <h1 className="text-2xl font-medium tracking-tight">{seller.data.full_name}</h1>
        <NewPurchaseLink sellerId={id} />
      </header>
      <Panel title="Seller profile"><SellerEditor key={seller.data.updated_at} seller={seller.data} /></Panel>
      <Panel title="Recent purchases">
        {!purchases.data?.length ? <p className="text-sm text-muted">No linked purchases.</p> : (
          <ul className="divide-y divide-white/5">
            {purchases.data.map(batch => (
              <li key={batch.id} className="py-2 text-sm">
                <Link href={`/purchases/${batch.id}`} className="text-accent">{batch.purchase_number}</Link>
                <span className="text-muted ml-2">{purchaseDate(batch.purchased_at)}{batch.void_reason && " · Voided"}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title="Seller changes"><PurchaseHistory entries={history.data ?? []} /></Panel>
    </div>
  );
}
