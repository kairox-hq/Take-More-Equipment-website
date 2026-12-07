"use client";

import { useCallback, useState } from "react";
import { createBrowserClient } from "@takemore/db";
import { Button, Field, Input, Panel, Select, Textarea } from "@takemore/ui";
import { CUSTOMER_SOURCES, LEAD_SOURCE_LABELS, type LeadSource, formatPhone, normalisePhone } from "@takemore/core";
import { useLiveSearch } from "@/lib/useLiveSearch";
import { customerForm, emptyCustomer, type CustomerForm } from "@/lib/customer";
import type { OrderDetail } from "@/lib/orders";

type Hit = { id: string; title: string; subtitle: string | null };
type Result = { ok: true; notice?: string } | { ok: false; error: string };
type CreateCustomer = CustomerForm & { source: LeadSource };

export default function CustomerPicker({
  lead, locked, canEditDetails = !locked, disabled = false, onAttach, onCreate, onEdit, onDone,
}: {
  lead: OrderDetail["lead"];
  locked: boolean;
  canEditDetails?: boolean;
  disabled?: boolean;
  onAttach: (leadId: string | null) => Promise<Result>;
  onCreate: (input: CreateCustomer) => Promise<Result>;
  onEdit: (leadId: string, input: CustomerForm) => Promise<Result>;
  onDone: (result: { ok: boolean; message?: string }) => void;
}) {
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"summary" | "search" | "create" | "edit">("summary");
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyCustomer);
  const [source, setSource] = useState<LeadSource>("walk_in");
  const inactive = saving || disabled;
  const fetcher = useCallback(async (term: string): Promise<Hit[]> => {
    const { data, error } = await createBrowserClient().rpc("search_everything", { p_query: term, p_limit: 12 });
    if (error) throw error;
    return (data ?? []).filter(row => row.kind === "lead");
  }, []);
  const { hits, loading, tooShort, failed } = useLiveSearch<Hit>(query, fetcher);

  const save = async (action: () => Promise<Result>) => {
    setSaving(true);
    try {
      const result = await action();
      if (result.ok) {
        setMode("summary");
        setQuery("");
      }
      onDone(result.ok ? { ok: true, message: result.notice } : { ok: false, message: result.error });
    } catch {
      onDone({ ok: false, message: "Could not confirm the change. Refresh and try again." });
    } finally {
      setSaving(false);
    }
  };

  const editing = mode === "edit" && canEditDetails ? lead : null;
  if (lead && (mode === "summary" || (locked && !editing))) {
    const name = lead.full_name?.trim() || lead.business_name?.trim() || "Customer";
    return <Panel title="2. Customer">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">{name}</p>
          <p className="text-xs text-muted break-words">
            {[lead.business_name !== name ? lead.business_name : null, lead.phone ? formatPhone(lead.phone) : null, lead.email]
              .filter(Boolean).join(" · ") || "No contact details"}
          </p>
        </div>
        {(canEditDetails || !locked) && <div className="flex flex-wrap gap-2">
          {canEditDetails && <Button type="button" variant="secondary" disabled={inactive} onClick={() => { setForm(customerForm(lead)); setMode("edit"); }}>
            Edit customer details
          </Button>}
          {!locked && <Button type="button" variant="ghost" disabled={inactive} onClick={() => setMode("search")}>Change customer</Button>}
        </div>}
      </div>
    </Panel>;
  }

  if (locked && !editing) return <Panel title="2. Customer"><p className="text-sm text-muted">No customer recorded.</p></Panel>;
  const editingDetails = Boolean(editing) || mode === "create";
  const bind = (key: keyof CustomerForm) => ({
    value: form[key],
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setForm(previous => ({ ...previous, [key]: value }));
    },
    disabled: inactive,
  });

  return <Panel title="2. Customer"
    subtitle={editing ? "Changes are saved to this customer's profile." : undefined}
    actions={<div className="flex flex-wrap gap-1">
      {!editing && <Button type="button" variant="ghost" disabled={inactive} onClick={() => {
        if (mode === "create") setMode("search");
        else { setForm(emptyCustomer); setSource("walk_in"); setMode("create"); }
      }}>{mode === "create" ? "Search instead" : "New customer"}</Button>}
      {lead && <Button type="button" variant="ghost" disabled={inactive} onClick={() => { setMode("summary"); setQuery(""); }}>Cancel</Button>}
    </div>}>
    {editingDetails ? (
      <form className="space-y-3" onSubmit={event => {
        event.preventDefault();
        if (inactive || (!form.phone.trim() && !form.email.trim())) return;
        void save(() => editing ? onEdit(editing.id, form) : onCreate({ ...form, source }));
      }}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Name"><Input {...bind("full_name")} autoFocus /></Field>
          <Field label="Business"><Input {...bind("business_name")} /></Field>
          <Field label="Phone" hint={form.phone && !normalisePhone(form.phone) ? "Not a full number" : undefined}>
            <Input type="tel" {...bind("phone")} />
          </Field>
          <Field label="Email"><Input type="email" {...bind("email")} /></Field>
          <Field label="VAT number"><Input {...bind("vat_number")} maxLength={80} /></Field>
          <Field label="Business registration number"><Input {...bind("business_registration_number")} maxLength={80} /></Field>
        </div>
        <Field label="Billing address"><Textarea {...bind("billing_address")} rows={2} /></Field>
        {!editing && <Field label="How did they reach us?">
          <Select value={source} disabled={inactive} onChange={event => setSource(event.target.value as LeadSource)}>
            {CUSTOMER_SOURCES.map(value => <option key={value} value={value}>{LEAD_SOURCE_LABELS[value]}</option>)}
          </Select>
        </Field>}
        <Button type="submit" disabled={inactive || (!form.phone.trim() && !form.email.trim())} loading={saving}>
          {editing ? "Save details" : "Save and attach"}
        </Button>
      </form>
    ) : (
      <div className="space-y-3">
        <Field label="Find a customer">
          <Input value={query} onChange={event => setQuery(event.target.value)} disabled={inactive}
            placeholder="Name, business, or the last digits of their number" />
        </Field>
        {failed ? <p role="alert" className="text-xs text-status-sold">Customer search could not load. Try again.</p>
          : loading ? <p role="status" className="text-xs text-muted">Searching…</p>
          : tooShort ? <p className="text-xs text-muted">Type at least two characters.</p>
          : hits.length === 0 ? <p className="text-xs text-muted">No matching customer.</p>
          : <ul className="space-y-1.5">{hits.map(hit => <li key={hit.id}>
            <button type="button" disabled={inactive} onClick={() => void save(() => onAttach(hit.id))}
              className="w-full text-left bg-background border border-border rounded-xl px-3 py-2.5 hover:border-white/25 disabled:opacity-50">
              <p className="text-sm text-white/90">{hit.title}</p>
              {hit.subtitle && <p className="text-xs text-muted">{hit.subtitle}</p>}
            </button>
          </li>)}</ul>}
        {lead && <Button type="button" variant="ghost" disabled={inactive} onClick={() => void save(() => onAttach(null))}>Remove customer</Button>}
      </div>
    )}
  </Panel>;
}
