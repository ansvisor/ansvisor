import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { promptVolumeEstimate, type VolumeEstimate } from '@/lib/volume-estimate';
import type { DemandLevel } from '@/lib/prompt-demand';
import {
  promptDemandDetails,
  promptsNeedingText,
  type DemandPrompt,
  type PromptDemandDetail,
  type PromptKeywordVolumes,
} from '@/lib/prompt-demand-level';

/** Prompt ids per request, so the filter stays well inside a URL's length. */
const DEMAND_CHUNK = 150;

/** Rows per request: PostgREST's own cap. */
const PAGE = 1000;

/**
 * These prompts' Demand as Tracked Prompts shows it (lib/prompt-demand-level.ts):
 * the bars, the level, and the keywords with their monthly Google searches,
 * for the Affected tab's Demand column, the prompt page and the action's
 * exports. No estimated AI searches reach a user (owner, 2026-12-14), and
 * Search Console doesn't move Demand.
 *
 * The bars rank a prompt among all the brand's prompts, not only these, so
 * they match Tracked Prompts. The brand's prompts are read with `client`: the
 * signed-in user's (RLS), or the admin client once the API has checked the
 * key's organization. Only those prompts' volumes are then read with the
 * admin client (prompt_volumes is server-only). Ids that aren't the brand's
 * get no level.
 */
export async function readPromptDemandDetails(
  client: SupabaseClient,
  brandId: string,
  promptIds: string[],
): Promise<Map<string, PromptDemandDetail>> {
  const wanted = new Set(promptIds);
  if (wanted.size === 0) return new Map();

  const prompts = await readBrandPrompts(client, brandId);
  if (!prompts.some((p) => wanted.has(p.id))) return new Map();
  const volumes = await readKeywordVolumes(prompts.map((p) => p.id));
  await readNeededTexts(client, brandId, prompts, volumes);

  const details = new Map<string, PromptDemandDetail>();
  for (const [id, detail] of promptDemandDetails(prompts, volumes)) {
    if (wanted.has(id)) details.set(id, detail);
  }
  return details;
}

/** A place in readPromptDemandRanking: its Demand, or null without keywords. */
export interface PromptDemandRank {
  promptId: string;
  detail: PromptDemandDetail | null;
}

/**
 * The brand's analyzed prompts, most searched first: by the total their
 * Demand bars rank (their own keywords' Google searches added up, or every
 * keyword's for a brand analyzed before 00626), then by id. A prompt whose analysis has no keywords comes last, with no Demand. For
 * get_prompt_volumes, whose pages list the most demand first, so the order
 * agrees with the levels it gives. Read as readPromptDemandDetails reads.
 */
export async function readPromptDemandRanking(
  client: SupabaseClient,
  brandId: string,
): Promise<PromptDemandRank[]> {
  const prompts = await readBrandPrompts(client, brandId);
  if (prompts.length === 0) return [];
  const volumes = await readKeywordVolumes(prompts.map((p) => p.id));
  await readNeededTexts(client, brandId, prompts, volumes);
  const details = promptDemandDetails(prompts, volumes);
  return [...volumes.keys()]
    .map((promptId) => ({ promptId, detail: details.get(promptId) ?? null }))
    .sort(
      (a, b) =>
        (b.detail?.total ?? -1) - (a.detail?.total ?? -1) ||
        (a.promptId < b.promptId ? -1 : a.promptId > b.promptId ? 1 : 0),
    );
}

/** All the brand's prompts, paused ones too, read with `client`. */
async function readBrandPrompts(client: SupabaseClient, brandId: string): Promise<DemandPrompt[]> {
  const prompts: DemandPrompt[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('prompts')
      .select('id, is_active, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as { id: string; is_active: boolean | null }[];
    for (const row of rows) prompts.push({ id: row.id, isActive: row.is_active !== false });
    if (rows.length < PAGE) break;
  }
  return prompts;
}

/**
 * The text of the prompts whose own keywords it tells apart
 * (promptsNeedingText: paused ones analyzed before 00626), read with
 * `client` and kept to the brand, set on `prompts`. Most brands have none.
 */
async function readNeededTexts(
  client: SupabaseClient,
  brandId: string,
  prompts: DemandPrompt[],
  volumes: ReadonlyMap<string, PromptKeywordVolumes>,
): Promise<void> {
  const ids = promptsNeedingText(prompts, volumes);
  if (ids.length === 0) return;
  const textOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += DEMAND_CHUNK) {
    const { data, error } = await client
      .from('prompts')
      .select('id, text, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .in('id', ids.slice(i, i + DEMAND_CHUNK));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as { id: string; text: string | null }[]) {
      if (row.text) textOf.set(row.id, row.text);
    }
  }
  for (const p of prompts) {
    const text = textOf.get(p.id);
    if (text) p.text = text;
  }
}

/**
 * These prompts' keywords and Google searches, with the admin client
 * (prompt_volumes is server-only): only ids already checked to be the
 * brand's. A prompt without an analysis has no entry.
 */
async function readKeywordVolumes(ids: string[]): Promise<Map<string, PromptKeywordVolumes>> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += DEMAND_CHUNK) chunks.push(ids.slice(i, i + DEMAND_CHUNK));
  const reads = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabaseAdmin
        .from('prompt_volumes')
        .select('prompt_id, keywords, prompt_keywords, google_volumes, location_code')
        .in('prompt_id', chunk);
      if (error) throw new Error(error.message);
      return (data ?? []) as {
        prompt_id: string;
        keywords: string[] | null;
        prompt_keywords: string[] | null;
        google_volumes: Record<string, number> | null;
        location_code: number | null;
      }[];
    }),
  );
  const volumes = new Map<string, PromptKeywordVolumes>();
  for (const row of reads.flat()) {
    volumes.set(row.prompt_id, {
      keywords: row.keywords,
      promptKeywords: row.prompt_keywords,
      googleVolumes: row.google_volumes,
      locationCode: row.location_code,
    });
  }
  return volumes;
}

/** These prompts' Demand levels, for agents and exports (readPromptDemandDetails). */
export async function readPromptDemandLevels(
  client: SupabaseClient,
  brandId: string,
  promptIds: string[],
): Promise<Map<string, DemandLevel>> {
  const levels = new Map<string, DemandLevel>();
  for (const [id, detail] of await readPromptDemandDetails(client, brandId, promptIds)) {
    levels.set(id, detail.level);
  }
  return levels;
}

/**
 * The estimated monthly AI searches of these prompts, each as an estimate, a
 * range and how sure it is (PROMPT-013). Internal: the prompt swap ranks by
 * it, and nothing shows it to a user. prompt_volumes is a server-only table,
 * so the prompts are first checked to be the brand's with `client` — the
 * signed-in user's (RLS), or the admin client once the API has checked the
 * key's organization — and only theirs are read with the admin client.
 */
export async function readPromptDemand(
  client: SupabaseClient,
  brandId: string,
  promptIds: string[],
): Promise<Map<string, VolumeEstimate>> {
  const demand = new Map<string, VolumeEstimate>();
  const ids = [...new Set(promptIds)];
  for (let i = 0; i < ids.length; i += DEMAND_CHUNK) {
    const chunk = ids.slice(i, i + DEMAND_CHUNK);
    const { data: visible, error } = await client
      .from('prompts')
      .select('id, prompt_sets!inner(brand_id)')
      .eq('prompt_sets.brand_id', brandId)
      .in('id', chunk);
    if (error) throw new Error(error.message);
    const allowed = (visible ?? []).map((row) => row.id as string);
    if (allowed.length === 0) continue;
    const { data: rows, error: volumeError } = await supabaseAdmin
      .from('prompt_volumes')
      .select(
        'prompt_id, est_ai_volume, google_volumes, ai_volume_multiplier, keywords, fetched_at',
      )
      .in('prompt_id', allowed);
    if (volumeError) throw new Error(volumeError.message);
    for (const row of rows ?? []) {
      const volume = Number(row.est_ai_volume ?? 0);
      if (volume <= 0) continue;
      demand.set(
        row.prompt_id as string,
        promptVolumeEstimate({
          estAiVolume: volume,
          googleVolumes: (row.google_volumes ?? {}) as Record<string, number>,
          aiVolumeMultiplier: Number(row.ai_volume_multiplier ?? 0),
          keywords: (row.keywords ?? []) as string[],
          fetchedAt: row.fetched_at as string,
        }),
      );
    }
  }
  return demand;
}
