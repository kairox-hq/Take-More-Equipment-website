"use client";

import { useEffect, useMemo, useState } from "react";

import { useSegment } from "@/components/SegmentProvider";
import type { Segment } from "@takemore/core";

export type IndexItem = {
  segments: Segment[];
  slug: string;
  sku?: string;
  title: string;
  brand: string;
  category: string;
  grade: string;
  price: number;
  image: string | null;
  sold: boolean;
  availability?: "available" | "reserved" | "on_hire";
  tags: string[];
};

export type CatalogueIndex = {
  /** Lines of business, in the order the shop offers them. */
  divisions: { slug: string; name: string; blurb: string; count: number }[];
  categories: {
    name: string;
    icon: string;
    blurb: string;
    count: number;
    divisionSlug: string;
    division: string;
  }[];
  items: IndexItem[];
};

/**
 * Check the catalogue when an overlay opens. Overlapping openings share the
 * same request, and the next opening can pick up changes from OPS.
 */
let pending: Promise<CatalogueIndex> | null = null;

const load = () => {
  pending ??= fetch("/api/catalogue", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : { divisions: [], categories: [], items: [] }))
    // A failed index should degrade to an empty overlay, never a broken page.
    .catch(() => ({ divisions: [], categories: [], items: [] }))
    .finally(() => { pending = null; });
  return pending;
};

export default function useCatalogueIndex(acrossSegments = false): CatalogueIndex | null {
  const { segment } = useSegment();
  const [index, setIndex] = useState<CatalogueIndex | null>(null);

  useEffect(() => {
    let alive = true;
    load().then((data) => {
      if (alive) setIndex(data);
    });
    return () => {
      alive = false;
    };
  }, []);

  return useMemo(() => {
    if (!index) return null;
    if (acrossSegments) return index;
    const items = index.items.filter((item) => item.segments?.includes(segment));
    return {
      items,
      divisions: index.divisions.filter((d) => d.slug === segment).map((d) => ({ ...d, count: items.length })),
      categories: index.categories.filter((c) => c.divisionSlug === segment || items.some((i) => i.category === c.name))
        .map((c) => ({ ...c, divisionSlug: segment, count: items.filter((i) => i.category === c.name).length })),
    };
  }, [index, segment, acrossSegments]);
}
