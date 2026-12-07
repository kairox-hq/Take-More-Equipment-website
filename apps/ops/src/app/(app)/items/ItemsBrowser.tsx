"use client";

import { useMemo, useState } from "react";
import { normaliseItemCode, STATUS_LABELS } from "@takemore/core";
import { Button } from "@takemore/ui";
import StockBoard from "./StockBoard";
import type { ItemRow } from "@/lib/queries";

/**
 * The desk-work view of stock: a search box and a "not live" filter over the
 * board.
 *
 * Search and filtering happen in memory. At the scale this business runs at —
 * hundreds of units, not hundreds of thousands — a round trip per keystroke
 * buys nothing, and instant filtering is the difference between a list you use
 * and a list you avoid.
 *
 * There is one arrangement, and it is the board. A flat list said the same
 * thing in a worse place: where a machine *is* is the question people open
 * Stock to ask, and the columns answer it before anything is read. The stage
 * filter went with the list — the columns are the stages, so filtering by one
 * would empty the other three for a reason the eye cannot see.
 */
export default function ItemsBrowser({ items }: { items: ItemRow[] }) {
  const [query, setQuery] = useState("");
  const [onlyDrafts, setOnlyDrafts] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();

    // Somebody reading a code off a machine types `a42`, not `A042`. Resolving
    // it the same way the database does means the short form finds the machine
    // exactly, instead of falling through to a substring search that would
    // match nothing. Null for anything that is not a code, which is most
    // searches — a title or a brand takes the ordinary path below.
    const code = normaliseItemCode(query);

    return items.filter((item) => {
      if (onlyDrafts && item.published_at) return false;
      if (!term) return true;
      if (code && item.sku === code) return true;
      return [item.title, item.brand, item.sku, item.category?.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term);
    });
  }, [items, query, onlyDrafts]);

  const toggle = (id: string, checked: boolean) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const exportSelected = async () => {
    if (exporting || selected.size === 0) return;
    setExporting(true);
    setExportError(null);
    try {
      const response = await fetch("/api/items/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify([...selected]),
      });
      if (!response.ok) {
        const message = response.headers.get("Content-Type")?.startsWith("text/plain")
          ? await response.text() : "Could not export the stock. Please try again.";
        setExportError(message);
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "takemore-stock.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExportError("Could not export the stock. Check your connection and try again.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      {/* Capped while the board below it is not: a search field the width of a
          desk monitor is harder to aim at, not easier. */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4 max-w-3xl">
        <div className="relative flex-1">
          <iconify-icon
            icon="solar:magnifer-linear"
            width="16"
            height="16"
            noobserver=""
            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, brand or code"
            className="w-full bg-card border border-border rounded-xl pl-9 pr-3 py-2.5 text-sm font-light
                       text-white/90 placeholder:text-muted/60 hover:border-white/20
                       focus:border-accent focus:outline-none transition-colors"
          />
        </div>

        <button
          onClick={() => setOnlyDrafts((v) => !v)}
          className={`rounded-xl px-4 py-2.5 text-sm font-light border transition-colors whitespace-nowrap ${
            onlyDrafts
              ? "border-accent/70 bg-accent/10 text-accent"
              : "border-border text-white/70 hover:border-white/25"
          }`}
        >
          Not live
        </button>
        <Button type="button" variant="secondary" aria-pressed={selecting} disabled={exporting}
          onClick={() => setSelecting(value => !value)}>
          {selecting ? "Back to stock board" : "Export selected items"}
        </Button>
      </div>

      {selecting && <div className="max-w-3xl mb-4 flex flex-wrap gap-2 items-center">
        <p className="text-sm mr-auto" role="status">{selected.size} selected</p>
        <Button type="button" variant="ghost" disabled={exporting || !filtered.some(item => !selected.has(item.id))}
          onClick={() => setSelected(previous => new Set([...previous, ...filtered.map(item => item.id)]))}>
          Select visible items
        </Button>
        <Button type="button" variant="ghost" disabled={exporting || selected.size === 0}
          onClick={() => setSelected(new Set())}>Clear selection</Button>
        <Button type="button" variant="primary" disabled={exporting || selected.size === 0} loading={exporting}
          onClick={() => void exportSelected()}>Download CSV</Button>
        {exportError && <p role="alert" className="basis-full whitespace-pre-line text-sm text-status-sold">{exportError}</p>}
      </div>}

      {/* Said out loud rather than shown as four empty columns: "Empty" under
          every stage reads as "no stock", not "your search matched nothing". */}
      {filtered.length === 0 ? (
        <p className="text-sm font-light text-muted py-10 text-center">
          Nothing matches that.
        </p>
      ) : selecting ? (
        <ul className="max-w-3xl divide-y divide-border rounded-xl border border-border bg-card">
          {filtered.map(item => <li key={item.id}>
            <label className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm">
              <input type="checkbox" className="accent-accent" checked={selected.has(item.id)} disabled={exporting}
                onChange={event => toggle(item.id, event.target.checked)} />
              <span className="font-mono">{item.sku}</span>
              <span>{item.title}</span>
              <span className="ml-auto text-xs text-muted">{STATUS_LABELS[item.status]}</span>
            </label>
          </li>)}
        </ul>
      ) : (
        <StockBoard items={filtered} />
      )}
    </>
  );
}
