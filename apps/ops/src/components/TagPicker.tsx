"use client";

import { useState } from "react";
import { Button, ChipGroup, Input } from "@takemore/ui";
import { addCatalogueTag } from "@/lib/catalogue-actions";
import type { TagOption } from "@/lib/catalogue";

export default function TagPicker({ tags, selected, categoryId, onToggle, disabled = false }: {
  tags: TagOption[]; selected: readonly string[]; categoryId: string;
  onToggle: (id: string) => void; disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [extra, setExtra] = useState<TagOption[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const all = [...tags, ...extra.filter(t => !tags.some(old => old.id === t.id))];
  const relevant = all.filter(t => t.category_ids.includes(categoryId));
  const choices = all.filter(t => selected.includes(t.id) ||
    (t.category_ids.includes(categoryId) && t.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  const create = async () => {
    setSaving(true); setError(null);
    try {
      const result = await addCatalogueTag(query.trim(), categoryId);
      if (!result.ok) { setError(result.error); return; }
      setExtra(old => [...old.filter(t => t.id !== result.tag.id), result.tag]);
      if (!selected.includes(result.tag.id)) onToggle(result.tag.id);
      setQuery("");
    } catch { setError("Could not add the tag. Please try again."); }
    finally { setSaving(false); }
  };
  return <div className="space-y-3">
    <Input aria-label="Search tags" placeholder={categoryId ? "Search or add a tag…" : "Choose a category first"}
      value={query} disabled={disabled || saving || !categoryId} maxLength={50} onChange={e => setQuery(e.target.value)} />
    <ChipGroup options={choices.map(t => ({ value: t.id, label: t.name }))} selected={selected}
      onToggle={onToggle} disabled={disabled || saving} />
    {categoryId && query.trim().length >= 2 && !relevant.some(t => t.name.toLocaleLowerCase() === query.trim().toLocaleLowerCase()) &&
      <Button variant="secondary" disabled={disabled} loading={saving} onClick={create}>Add “{query.trim()}”</Button>}
    {error && <p role="alert" className="text-xs text-status-sold">{error}</p>}
  </div>;
}
