import { Field, Input, Textarea } from "@takemore/ui";
import type { Supplier } from "@/lib/consignment";

export default function SupplierFields({ supplier }: { supplier?: Supplier }) {
  return <>
    <Field label="Supplier name" required><Input name="name" defaultValue={supplier?.name} required maxLength={200} /></Field>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Email"><Input type="email" name="email" defaultValue={supplier?.email ?? ""} maxLength={254} /></Field>
      <Field label="Phone"><Input type="tel" name="phone" defaultValue={supplier?.phone ?? ""} maxLength={40} /></Field>
    </div>
    <Field label="Payment details"><Textarea name="payment_details" defaultValue={supplier?.payment_details ?? ""} maxLength={1000} rows={2} /></Field>
    <Field label="Private notes"><Textarea name="private_notes" defaultValue={supplier?.private_notes ?? ""} maxLength={4000} rows={2} /></Field>
  </>;
}
