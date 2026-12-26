import type { createClient } from '@/lib/supabase/server';
import { recordPromptChange, sessionActorId, type PromptChange } from './record';

type Client = Awaited<ReturnType<typeof createClient>>;

/** A changed prompt, as the write that changed it read it back (CHANGED_PROMPT). */
export interface ChangedPromptRow {
  id: string;
  text: string | null;
  prompt_set_id: string | null;
}

/** The columns a write reads back to log what it changed. */
export const CHANGED_PROMPT = 'id, text, prompt_set_id';

/**
 * Logs a change to a brand's prompts in the activity log (00602), in the
 * brand's own workspace as the person reads it. Never throws: the change
 * went through either way.
 */
export async function logPromptChange(
  supabase: Client,
  change: PromptChange,
  brandId: string,
  prompts: () => { id: string; text: string | null }[],
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    const { data: brand } = await supabase
      .from('brands')
      .select('organization_id')
      .eq('id', brandId)
      .maybeSingle();
    if (!brand?.organization_id) return;
    await recordPromptChange(change, {
      organizationId: brand.organization_id as string,
      brandId,
      actorId: await sessionActorId(supabase),
      prompts: prompts(),
      details,
    });
  } catch (err) {
    console.error('Activity log: could not log a prompt change:', err);
  }
}

/** Logs changed prompts, one row per brand they are of. Never throws. */
export async function logChangedPrompts(
  supabase: Client,
  change: PromptChange,
  rows: ChangedPromptRow[],
  details?: Record<string, unknown>,
): Promise<void> {
  try {
    const setIds = [
      ...new Set(rows.map((r) => r.prompt_set_id).filter((id): id is string => !!id)),
    ];
    if (setIds.length === 0) return;
    const { data: sets } = await supabase
      .from('prompt_sets')
      .select('id, brand_id')
      .in('id', setIds);
    const brandOf = new Map((sets ?? []).map((set) => [set.id as string, set.brand_id as string]));
    const byBrand = new Map<string, ChangedPromptRow[]>();
    for (const row of rows) {
      const brandId = row.prompt_set_id ? brandOf.get(row.prompt_set_id) : undefined;
      if (brandId) byBrand.set(brandId, [...(byBrand.get(brandId) ?? []), row]);
    }
    for (const [brandId, changed] of byBrand) {
      await logPromptChange(
        supabase,
        change,
        brandId,
        () => changed.map((row) => ({ id: row.id, text: row.text })),
        details,
      );
    }
  } catch (err) {
    console.error('Activity log: could not log changed prompts:', err);
  }
}
