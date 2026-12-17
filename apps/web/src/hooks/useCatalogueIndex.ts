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

const EMPTY_INDEX: CatalogueIndex = { divisions: [], categories: [], items: [] };
const RECENT_INDEX_MS = 30_000;
let pending: Promise<CatalogueIndex> | null = null;
let lastIndex: { data: CatalogueIndex; loadedAt: number } | null = null;

/** Share the preloaded index with overlays and refresh it after a short interval. */
export function preloadCatalogueIndex(): Promise<CatalogueIndex> {
  if (lastIndex && Date.now() - lastIndex.loadedAt < RECENT_INDEX_MS) {
    return Promise.resolve(lastIndex.data);
  }
  pending ??= fetch("/api/catalogue", { cache: "no-store", referrerPolicy: "no-referrer" })
    .then(async (response) => {
      if (!response.ok) return lastIndex?.data ?? EMPTY_INDEX;
      const data: CatalogueIndex = await response.json();
      lastIndex = { data, loadedAt: Date.now() };
      return data;
    })
    .catch(() => lastIndex?.data ?? EMPTY_INDEX)
    .finally(() => { pending = null; });
  return pending;
}

export default function useCatalogueIndex(acrossSegments = false, enabled = true): CatalogueIndex | null {
  const { segment } = useSegment();
  const [index, setIndex] = useState<CatalogueIndex | null>(() => lastIndex?.data ?? null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    preloadCatalogueIndex().then((data) => {
      if (alive) setIndex(data);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);

  return useMemo(() => {
    if (!enabled || !index) return null;
    if (acrossSegments) return index;
    const items = index.items.filter((item) => item.segments?.includes(segment));
    return {
      items,
      divisions: index.divisions.filter((d) => d.slug === segment).map((d) => ({ ...d, count: items.length })),
      categories: index.categories.filter((c) => c.divisionSlug === segment || items.some((i) => i.category === c.name))
        .map((c) => ({ ...c, divisionSlug: segment, count: items.filter((i) => i.category === c.name).length })),
    };
  }, [index, segment, acrossSegments, enabled]);
}
