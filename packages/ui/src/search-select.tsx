"use client";

import { useEffect, useId, useState } from "react";

type Option = { value: string; label: string; group?: string };

/** A searchable, keyboard-accessible choice that only commits a real option. */
export function SearchSelect({ value, options, onChange, label, placeholder = "Choose…", disabled = false }: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const normalise = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const filtered = options.filter(o => normalise(`${o.label} ${o.group ?? ""}`).includes(normalise(query)));
  const choices = query.trim() ? filtered : [{ value: "", label: placeholder }, ...filtered];
  useEffect(() => { if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [active, id, open]);
  const choose = (next: string) => { onChange(next); setOpen(false); setQuery(""); };
  return <div className="relative" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setQuery(""); }
  }}>
    <input role="combobox" aria-label={label} aria-expanded={open} aria-controls={`${id}-options`}
      aria-autocomplete="list" aria-activedescendant={open && choices.length ? `${id}-${active}` : undefined}
      autoComplete="off" disabled={disabled} placeholder={placeholder}
      value={open ? query : options.find(o => o.value === value)?.label ?? ""}
      onFocus={() => { setQuery(""); setActive(0); setOpen(true); }}
      onClick={() => setOpen(true)}
      onChange={e => { setQuery(e.target.value); setActive(0); setOpen(true); }}
      onKeyDown={e => {
        if (e.key === "Escape") { e.preventDefault(); setOpen(false); setQuery(""); }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault(); setOpen(true);
          setActive(n => Math.max(0, Math.min(choices.length - 1, n + (e.key === "ArrowDown" ? 1 : -1))));
        }
        if (e.key === "Enter" && open) { e.preventDefault(); choose(choices[active]?.value ?? value); }
      }}
      className="w-full bg-card border border-border rounded-xl px-3 py-2.5 text-sm font-light text-white/90 placeholder:text-muted/60 focus:border-accent focus:outline-none disabled:opacity-40" />
    {open && <ul id={`${id}-options`} role="listbox" aria-label={label}
      className="absolute z-40 mt-1 max-h-64 overflow-auto w-full bg-card border border-border rounded-xl shadow-xl">
      {choices.map((o, index) => <li key={o.value} id={`${id}-${index}`} role="option" aria-selected={value === o.value}
        onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActive(index)} onClick={e => { e.preventDefault(); choose(o.value); }}
        className={`px-3 py-2 text-sm cursor-pointer ${index === active ? "bg-accent/10 text-accent" : "text-white/90"}`}>
        {o.group && <span className="block text-[10px] text-muted">{o.group}</span>}{o.label}
      </li>)}
      {choices.length === 0 && query && <li className="px-3 py-2 text-xs text-muted">No matching options.</li>}
    </ul>}
  </div>;
}
