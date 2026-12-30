'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  SAVED_VIEW_PAGES,
  VIEWS_MAX,
  VIEW_NAME_MAX,
  readViewConfig,
  type SavedView,
  type SavedViewConfig,
  type SavedViewPage,
} from '@/lib/saved-views';

/**
 * Named views of a list's filters (#4238, 00796), read and written through
 * RLS: a member reads and writes their own and reads the brand's shared ones;
 * an admin or manager writes those. Nobody sees a colleague's personal view.
 * Failures come back as a value: production masks a thrown error's message.
 */

const text = z.string().max(400);
const configSchema = z.object({
  filters: z.record(z.string().max(40), z.union([text, z.array(text).max(100)])),
  columns: z.object({ order: z.array(text).max(60), hidden: z.array(text).max(60) }).optional(),
});
const nameSchema = z.string().trim().min(1).max(VIEW_NAME_MAX);
const pageSchema = z.enum(SAVED_VIEW_PAGES);
const id = z.guid();

export type SavedViewError = 'invalid' | 'forbidden' | 'full' | 'failed';
export type SavedViewResult = { ok: true; view: SavedView } | { ok: false; error: SavedViewError };

export interface SavedViews {
  views: SavedView[];
  /** The names of the competitors the views filter by; one removed since isn't here. */
  rivals: Record<string, string>;
}

const COLUMNS = 'id, name, user_id, config';
const viewOf = (row: { id: string; name: string; user_id: string | null; config: unknown }) => ({
  id: row.id,
  name: row.name,
  shared: row.user_id === null,
  config: readViewConfig(row.config),
});

/** RLS refusing an insert (42501); the rest is a failure to say "try again" about. */
const errorOf = (error: { code?: string }): SavedViewError =>
  error.code === '42501' ? 'forbidden' : 'failed';

export async function getSavedViews(brandId: string, page: SavedViewPage): Promise<SavedViews> {
  if (!id.safeParse(brandId).success || !pageSchema.safeParse(page).success) {
    throw new Error('invalid');
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('saved_views')
    .select(COLUMNS)
    .eq('brand_id', brandId)
    .eq('page', page)
    .order('created_at');
  if (error) throw error;
  const views = (data ?? []).map(viewOf);
  const picked = [
    ...new Set(
      views
        .map((view) => view.config.filters.rival)
        .filter((rival): rival is string => id.safeParse(rival).success),
    ),
  ];
  if (picked.length === 0) return { views, rivals: {} };
  const competitors = await supabase
    .from('competitors')
    .select('id, name')
    .eq('brand_id', brandId)
    .in('id', picked);
  if (competitors.error) throw competitors.error;
  return {
    views,
    rivals: Object.fromEntries((competitors.data ?? []).map((c) => [c.id, c.name])),
  };
}

export async function createSavedView(
  brandId: string,
  page: SavedViewPage,
  view: { name: string; shared: boolean; config: SavedViewConfig },
): Promise<SavedViewResult> {
  const name = nameSchema.safeParse(view?.name);
  const config = configSchema.safeParse(view?.config);
  if (
    !id.safeParse(brandId).success ||
    !pageSchema.safeParse(page).success ||
    !name.success ||
    !config.success
  ) {
    return { ok: false, error: 'invalid' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'forbidden' };
  const userId = view.shared === true ? null : user.id;

  const kept = supabase
    .from('saved_views')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .eq('page', page);
  const { count, error: countError } = await (userId
    ? kept.eq('user_id', userId)
    : kept.is('user_id', null));
  if (countError) return { ok: false, error: 'failed' };
  if ((count ?? 0) >= VIEWS_MAX) return { ok: false, error: 'full' };

  const { data, error } = await supabase
    .from('saved_views')
    .insert({
      brand_id: brandId,
      page,
      user_id: userId,
      created_by: user.id,
      name: name.data,
      config: config.data,
    })
    .select(COLUMNS)
    .single();
  if (error) return { ok: false, error: errorOf(error) };
  return { ok: true, view: viewOf(data) };
}

/**
 * Rename a view, put other filters in it, share it with the brand or take it
 * back as one's own. RLS decides who may: a view someone can't write matches
 * no row.
 */
export async function updateSavedView(
  brandId: string,
  viewId: string,
  change: { name?: string; config?: SavedViewConfig; shared?: boolean },
): Promise<SavedViewResult> {
  const name = nameSchema.optional().safeParse(change?.name);
  const config = configSchema.optional().safeParse(change?.config);
  if (
    !id.safeParse(brandId).success ||
    !id.safeParse(viewId).success ||
    !name.success ||
    !config.success
  ) {
    return { ok: false, error: 'invalid' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: 'forbidden' };
  const { data, error } = await supabase
    .from('saved_views')
    .update({
      ...(name.data !== undefined && { name: name.data }),
      ...(config.data !== undefined && { config: config.data }),
      ...(typeof change.shared === 'boolean' && { user_id: change.shared ? null : user.id }),
      updated_at: new Date().toISOString(),
    })
    .eq('brand_id', brandId)
    .eq('id', viewId)
    .select(COLUMNS);
  if (error) return { ok: false, error: errorOf(error) };
  if (!data?.[0]) return { ok: false, error: 'forbidden' };
  return { ok: true, view: viewOf(data[0]) };
}

export async function deleteSavedView(
  brandId: string,
  viewId: string,
): Promise<{ ok: true } | { ok: false; error: SavedViewError }> {
  if (!id.safeParse(brandId).success || !id.safeParse(viewId).success) {
    return { ok: false, error: 'invalid' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('saved_views')
    .delete()
    .eq('brand_id', brandId)
    .eq('id', viewId)
    .select('id');
  if (error) return { ok: false, error: errorOf(error) };
  return data?.length ? { ok: true } : { ok: false, error: 'forbidden' };
}
