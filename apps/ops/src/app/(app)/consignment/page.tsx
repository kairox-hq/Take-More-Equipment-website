import Link from "next/link";
import { Panel } from "@takemore/ui";
import { requireStaff, supabase } from "@/lib/supabase";
import { saveSupplier } from "./actions";
import ConsignmentForm from "./ConsignmentForm";
import SupplierFields from "./SupplierFields";

export default async function ConsignmentPage() {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.from("consignment_suppliers").select("id,name").order("name").order("id");
  if (error) throw new Error("Could not load consignment suppliers.");

  return <div className="max-w-4xl space-y-4">
    <header>
      <Link href="/items" className="text-xs text-muted hover:text-white">← Stock</Link>
      <h1 className="text-xl font-medium mt-2">Consignment</h1>
    </header>
    <Panel title="Suppliers">
      {data.length === 0 ? <p className="text-sm text-muted">No consignment suppliers yet.</p> : <ul className="divide-y divide-border">
        {data.map(supplier => <li key={supplier.id}><Link className="block py-3 text-sm hover:text-accent" href={`/consignment/${supplier.id}`}>{supplier.name}</Link></li>)}
      </ul>}
    </Panel>
    <Panel title="New supplier">
      <ConsignmentForm action={saveSupplier.bind(null,null)} label="Add supplier"><SupplierFields /></ConsignmentForm>
    </Panel>
  </div>;
}
