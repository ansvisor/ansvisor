'use server';

import { createClient } from '@/lib/supabase/server';

/** A tracked prompt in the command palette: its id (its page) and its words. */
export interface PalettePrompt {
  id: string;
  text: string;
}

/**
 * The open brand's tracked prompts for the command palette (#3464), read
 * once when it opens: one read with the person's own client, so row-level
 * security keeps it to their organization, and to the brand asked for. Only
 * the id and the words, newest first, at most 2,000 of them.
 * Reads only: nothing that writes, runs or costs.
 */
export async function getPalettePrompts(brandId: string): Promise<PalettePrompt[]> {
  if (!/^[0-9a-f-]{36}$/i.test(brandId)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('prompts')
    .select('id, text, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({ id: row.id, text: row.text }));
}
