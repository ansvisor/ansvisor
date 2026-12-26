import { revalidatePath } from 'next/cache';
import type { dbClient } from '@/lib/supabase/scoped';

/**
 * Pausing some of a brand's prompts, as Chat's pause_prompts (CHAT-20 §9
 * row 22) and the MCP tool of the same name do it: a paused prompt stops
 * being tracked, frees its locations and keeps its history. Written with the
 * client it is given: the person's own (lib/actions/prompt) or the service
 * role once the caller's role and brand are checked (lib/mcp/tracking-writes).
 */

export type Client = Awaited<ReturnType<typeof dbClient>>;

export type PauseBrandPromptsResult =
  | { ok: true; paused: string[] }
  | { ok: false; reason: 'forbidden_role' | 'not_found' | 'failed'; message: string };

/** As pausePromptsWith answers: with the paused prompts' texts too, for the activity log. */
export type PausedPromptsResult =
  | { ok: true; paused: string[]; prompts: { id: string; text: string | null }[] }
  | Extract<PauseBrandPromptsResult, { ok: false }>;

/** The ids of a brand's prompt sets: a prompt names its set, the set its brand. */
export async function brandSetIds(supabase: Client, brandId: string): Promise<string[]> {
  const { data, error } = await supabase.from('prompt_sets').select('id').eq('brand_id', brandId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => row.id as string);
}

/**
 * Only the brand's prompts among the ids that are active now, as the table's
 * bulk Pause pauses them (pausing is never metered); the ones paused come
 * back, and none paused is a refusal.
 */
export async function pausePromptsWith(
  supabase: Client,
  brandId: string,
  ids: string[],
): Promise<PausedPromptsResult> {
  const sets = await brandSetIds(supabase, brandId);
  if (sets.length === 0) {
    return { ok: false, reason: 'not_found', message: "None of these prompts is this brand's." };
  }
  const { data, error } = await supabase
    .from('prompts')
    .update({ is_active: false })
    .in('prompt_set_id', sets)
    .in('id', ids)
    .eq('is_active', true)
    .select('id, text');
  if (error) return { ok: false, reason: 'failed', message: error.message };
  const prompts = (data ?? []).map((row) => ({
    id: row.id as string,
    text: (row.text as string | null) ?? null,
  }));
  const paused = prompts.map((prompt) => prompt.id);
  if (paused.length === 0) {
    return {
      ok: false,
      reason: 'not_found',
      message: "None of these prompts is one of this brand's active prompts.",
    };
  }
  revalidatePath('/dashboard/prompts');
  return { ok: true, paused, prompts };
}
