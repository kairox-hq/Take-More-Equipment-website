"use server";

import { requireStaff, supabase } from "./supabase";
import type { TagOption } from "./catalogue";

export async function addCatalogueTag(name: string, categoryId: string): Promise<
  { ok: true; tag: TagOption } | { ok: false; error: string }
> {
  await requireStaff();
  const client = await supabase();
  const { data, error } = await client.rpc("add_catalogue_tag", { p_name: name, p_category_id: categoryId });
  if (error) return { ok: false, error: error.message };
  return { ok: true, tag: data as TagOption };
}
