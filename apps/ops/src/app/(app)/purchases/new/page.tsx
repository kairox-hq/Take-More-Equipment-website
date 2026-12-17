import Link from "next/link";
import { Panel } from "@takemore/ui";
import { BatchEditor } from "../PurchaseForms";
import { requirePurchases, uuid } from "@/lib/purchases";
import { requireStaff } from "@/lib/supabase";
import { localPurchaseDate } from "@/lib/purchase-types";

export default async function NewPurchasePage({ searchParams }: { searchParams: Promise<{ seller?: string }> }) {
  const client = await requirePurchases();
  const { seller } = await searchParams;
  const [profile, people, session] = await Promise.all([
    seller && uuid(seller) ? client.from("purchase_sellers").select("id, full_name").eq("id", seller).maybeSingle() : null,
    client.from("staff_profiles").select("user_id, full_name, active").eq("active", true).not("approved_at", "is", null).order("full_name"),
    requireStaff(),
  ]);
  if (profile?.error || people.error) throw new Error("Could not open the purchase form.");
  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/purchases" className="text-sm text-accent">← Purchases</Link>
      <h1 className="text-2xl font-medium tracking-tight">New purchase</h1>
      <Panel>
        <BatchEditor initialSeller={profile?.data ?? undefined} staff={people.data ?? []} currentStaff={session.userId} localNow={localPurchaseDate()} />
      </Panel>
    </div>
  );
}
