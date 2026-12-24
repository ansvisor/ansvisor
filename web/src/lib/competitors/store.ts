import { revalidatePath } from 'next/cache';
import type { dbClient } from '@/lib/supabase/scoped';
import type { Competitor } from '@/types';
import { invalidateVisibilityCache } from '@/lib/visibility-cache/invalidate';
import { scheduleShoppingCardRematch } from '@/lib/shopping-card-rematch';
import { COMPETITOR_TYPE_MAX_LENGTH, normalizeCompetitorType } from '@/lib/competitor-types';
import { mergedMatch, type MergedCompetitorRow } from '@/lib/competitor-merge';

/**
 * A brand's competitors as Chat's add_competitors and remove_competitor
 * (CHAT-20 §9 rows 30, 32) and the MCP tools of the same names change them.
 * Written with the client it is given: the person's own (row-level security
 * decides, lib/actions/competitor) or the service role once the caller's
 * role and brand are checked (lib/mcp/tracking-writes). Plain server module,
 * so nothing here is a Server Action of its own.
 */

export type Client = Awaited<ReturnType<typeof dbClient>>;

export function mapRow(row: Record<string, unknown>): Competitor {
  return {
    id: row.id as string,
    brandId: row.brand_id as string,
    name: row.name as string,
    domain: (row.domain as string) ?? '',
    type: (row.type as string | null) ?? null,
  };
}

export const TYPE_TOO_LONG = `A competitor type can be at most ${COMPETITOR_TYPE_MAX_LENGTH} characters.`;

/**
 * The types the brand's competitors have (00542), but for the ones named in
 * `except`: what a typed type is matched against, so "airline" joins the
 * brand's "Airline". The competitors being changed are left out, so one can
 * still change its own label's case.
 */
export async function brandCompetitorTypes(
  supabase: Client,
  brandId: string,
  except: readonly string[] = [],
): Promise<string[]> {
  const { data, error } = await supabase
    .from('competitors')
    .select('id, type')
    .eq('brand_id', brandId)
    .not('type', 'is', null);
  if (error) throw new Error(error.message);
  return (data ?? [])
    .filter((row) => !except.includes(row.id as string))
    .map((row) => row.type as string);
}

/** A competitor's domain as two are compared: scheme, www, case and trailing slash aside. */
export const domainKey = (domain: string) =>
  domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '');

/** A database without merged_competitors yet (the web deployed ahead of 00543). */
export function missingMergedTable(error: { code?: string; message?: string }): boolean {
  return (
    (error.code === '42P01' || error.code === 'PGRST205') &&
    (error.message ?? '').includes('merged_competitors')
  );
}

/** The brand's merged competitors (00543), read through the person's own client. */
export async function readMergedRows(
  supabase: Client,
  brandId: string,
): Promise<MergedCompetitorRow[]> {
  const { data, error } = await supabase
    .from('merged_competitors')
    .select('id, merged_into_id, name, domain')
    .eq('brand_id', brandId);
  if (error) {
    if (missingMergedTable(error)) return [];
    throw new Error(error.message);
  }
  return (data ?? []) as MergedCompetitorRow[];
}

export async function keptName(supabase: Client, competitorId: string): Promise<string> {
  const { data } = await supabase
    .from('competitors')
    .select('name')
    .eq('id', competitorId)
    .maybeSingle();
  return (data?.name as string | undefined) ?? '';
}

/**
 * Add one competitor to a brand, as the Competitors page adds one: its type
 * matched to the brand's labels, refused when it is merged into another
 * (00543). Throws on a refusal, as addCompetitor does.
 */
export async function insertCompetitorWith(
  supabase: Client,
  brandId: string,
  input: { name: string; domain: string; type?: string | null },
): Promise<Competitor> {
  // Its type (00542), when one was picked: one of the brand's own labels in
  // any case is stored as the brand wrote it.
  let type: string | null = null;
  if (input.type?.trim()) {
    const normalized = normalizeCompetitorType(
      input.type,
      await brandCompetitorTypes(supabase, brandId),
    );
    if (!normalized.ok) throw new Error(TYPE_TOO_LONG);
    type = normalized.type;
  }

  // One merged into another (00543) is that one already: answers naming it
  // count for it. Unmerge it instead of adding it again.
  const merged = mergedMatch(input, await readMergedRows(supabase, brandId).catch(() => []));
  if (merged) {
    throw new Error(
      `${merged.name} is merged into ${(await keptName(supabase, merged.merged_into_id)) || 'another competitor'}: answers naming it already count there. Unmerge it to track it on its own.`,
    );
  }

  const { data, error } = await supabase
    .from('competitors')
    .insert({
      brand_id: brandId,
      name: input.name.trim(),
      domain: input.domain
        .trim()
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, ''),
      ...(type ? { type } : {}),
    })
    .select()
    .single();

  if (error || !data) throw new Error(error?.message ?? 'Failed to add competitor');

  revalidatePath('/dashboard/brands');
  await invalidateVisibilityCache(brandId);
  // Cards naming it, stored before, become its (00577).
  scheduleShoppingCardRematch(brandId);
  return mapRow(data as Record<string, unknown>);
}

export type AddCompetitorsResult =
  | {
      ok: true;
      /** partial: some weren't added (CHAT-20 §11a), each with why. */
      code: 'ok' | 'partial';
      added: Competitor[];
      skipped: {
        name: string;
        domain: string;
        type?: string | null;
        /** merged: one merged into another competitor (00543), named in mergedInto. */
        reason: 'duplicate' | 'merged' | 'failed';
        mergedInto?: { id: string; name: string };
      }[];
    }
  | { ok: false; reason: 'forbidden_role' | 'duplicate' | 'failed'; message: string };

/**
 * Add competitors to a brand: a domain (or, without one, a name) the brand
 * already has is skipped (the natural key, CHAT-20 §11c), as is one merged
 * into another; each of the rest through insertCompetitorWith.
 */
export async function addCompetitorsWith(
  supabase: Client,
  brandId: string,
  items: { name: string; domain: string; type?: string | null }[],
): Promise<AddCompetitorsResult> {
  let existing: Competitor[];
  let merged: MergedCompetitorRow[];
  try {
    const read = await supabase
      .from('competitors')
      .select('*')
      .eq('brand_id', brandId)
      .order('created_at', { ascending: true });
    if (read.error) throw new Error(read.error.message);
    existing = (read.data ?? []).map((r) => mapRow(r as Record<string, unknown>));
    merged = await readMergedRows(supabase, brandId);
  } catch (err) {
    return {
      ok: false,
      reason: 'failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
  const keyOf = (c: { name: string; domain: string }) =>
    c.domain.trim() ? `d:${domainKey(c.domain)}` : `n:${c.name.trim().toLowerCase()}`;
  const known = new Set(existing.map(keyOf));
  const added: Competitor[] = [];
  const skipped: Extract<AddCompetitorsResult, { ok: true }>['skipped'] = [];
  for (const item of items) {
    if (known.has(keyOf(item))) {
      skipped.push({ ...item, reason: 'duplicate' });
      continue;
    }
    // Merged into another (00543): that one already counts it. Offer it, never a second copy.
    const alias = mergedMatch(item, merged);
    const kept = alias && existing.find((c) => c.id === alias.merged_into_id);
    if (alias) {
      skipped.push({
        ...item,
        reason: 'merged',
        mergedInto: { id: alias.merged_into_id, name: kept?.name ?? '' },
      });
      continue;
    }
    known.add(keyOf(item));
    try {
      added.push(await insertCompetitorWith(supabase, brandId, item));
    } catch {
      skipped.push({ ...item, reason: 'failed' });
    }
  }
  if (added.length === 0) {
    const merges = skipped.filter((s) => s.reason === 'merged');
    return skipped.every((s) => s.reason === 'duplicate' || s.reason === 'merged')
      ? {
          ok: false,
          reason: 'duplicate',
          message:
            merges.length > 0
              ? `The brand already has these competitors. ${merges
                  .map((s) => `${s.name} is merged into ${s.mergedInto?.name || 'another one'}`)
                  .join('; ')}: answers naming it already count there.`
              : 'The brand already has these competitors.',
        }
      : { ok: false, reason: 'failed', message: "The competitors couldn't be added." };
  }
  return { ok: true, code: skipped.length > 0 ? 'partial' : 'ok', added, skipped };
}

/**
 * Delete a competitor, as the Competitors page does: its page events and
 * timeline scans go with it, and its actions' links are marked deleted
 * (00244). A delete the row rules don't allow removes nothing rather than
 * failing: say so instead of reporting it removed.
 */
export async function deleteCompetitorWith(supabase: Client, id: string): Promise<void> {
  const { data, error } = await supabase
    .from('competitors')
    .delete()
    .eq('id', id)
    .select('id, brand_id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error("The competitor couldn't be removed.");

  revalidatePath('/dashboard/brands');
  const brandId = (data[0] as { brand_id?: string }).brand_id;
  await invalidateVisibilityCache(brandId);
  // Its cards are no competitor's any more (00577).
  scheduleShoppingCardRematch(brandId);
}

export type RemoveBrandCompetitorResult =
  | { ok: true; removed: Competitor }
  | { ok: false; reason: 'forbidden_role' | 'not_found' | 'failed'; message: string };

/** Remove one of the brand's own competitors; any other id is not found. */
export async function removeCompetitorWith(
  supabase: Client,
  brandId: string,
  competitorId: string,
): Promise<RemoveBrandCompetitorResult> {
  const { data, error } = await supabase
    .from('competitors')
    .select('*')
    .eq('id', competitorId)
    .eq('brand_id', brandId)
    .maybeSingle();
  if (error) return { ok: false, reason: 'failed', message: error.message };
  if (!data) {
    return {
      ok: false,
      reason: 'not_found',
      message: "That competitor isn't one of this brand's.",
    };
  }
  try {
    await deleteCompetitorWith(supabase, competitorId);
  } catch (err) {
    return {
      ok: false,
      reason: 'failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
  return { ok: true, removed: mapRow(data as Record<string, unknown>) };
}
