'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import {
  THANK_YOU_COUNT_DAYS,
  THANK_YOU_PAGE_LIMIT,
  cleanUrlContains,
  isThankYouGoal,
  parseFixedValue,
  parseThankYouPages,
  thankYouPageOf,
  type ThankYouPage,
  type ThankYouPageError,
} from '@/lib/thank-you-pages';

/**
 * A brand's thank-you pages (00616), for the conversions card in Settings ›
 * Brands › Tracking: read by any member who may see the brand, added,
 * changed and removed by its Admins and Managers. Read and written as the
 * signed-in person, so the table's policies keep it to brands they can
 * reach, and writes to its Admins and Managers. No admin client. A page
 * saved counts on the brand's stored pageviews of the last 30 days
 * (apply_thank_you_page), and a page removed takes its conversions with it
 * (the table's delete trigger). Errors come back as values.
 */

const guid = z.guid();

/** A database without 00616 yet: no pages to show. */
const MISSING = new Set(['42P01', 'PGRST205', '42883', 'PGRST202']);

const COLUMNS = 'id, url_contains, goal, value, currency';

export type ThankYouPageSaveError =
  | ThankYouPageError
  | 'invalid'
  | 'duplicate'
  | 'limit'
  | 'forbidden'
  | 'failed';

/** The brand's pages, the first added first, each with its last 30 days' conversions. */
export async function getThankYouPages(brandId: string): Promise<ThankYouPage[]> {
  if (!guid.safeParse(brandId).success) return [];
  const supabase = await createClient();
  const [pages, counts] = await Promise.all([
    supabase
      .from('brand_thank_you_pages')
      .select(COLUMNS)
      .eq('brand_id', brandId)
      .order('created_at', { ascending: true })
      .limit(THANK_YOU_PAGE_LIMIT),
    supabase.rpc('thank_you_page_counts', { p_brand_id: brandId, p_days: THANK_YOU_COUNT_DAYS }),
  ]);
  if (pages.error) {
    if (MISSING.has(pages.error.code)) return [];
    throw new Error(pages.error.message);
  }
  // The counts read as none when they can't be read; the pages still show.
  if (counts.error) console.error('[thank-you-pages] the counts read failed', counts.error);
  return parseThankYouPages(pages.data ?? [], counts.error ? [] : (counts.data ?? []));
}

function writeError(error: { code?: string; message?: string }): ThankYouPageSaveError {
  if (error.code === '23505') return 'duplicate';
  if (error.code === '42501') return 'forbidden';
  if (error.code === '23514') return /at most 20/.test(error.message ?? '') ? 'limit' : 'invalid';
  return 'failed';
}

/**
 * Adds a page, or changes one (`id`), then counts it on the brand's stored
 * pageviews of the last 30 days. `counted` is false when the page was saved
 * but that count failed: it is counted again on its next save, and new
 * pageviews count either way. At most THANK_YOU_PAGE_LIMIT a brand.
 */
export async function saveThankYouPage(input: {
  brandId: string;
  id?: string | null;
  urlContains: string;
  goal: string;
  value: string | number | null;
  currency: string | null;
}): Promise<{ page: ThankYouPage; counted: boolean } | { error: ThankYouPageSaveError }> {
  await assertWritable({ brandId: input.brandId });
  if (!guid.safeParse(input.brandId).success) return { error: 'invalid' };
  if (input.id && !guid.safeParse(input.id).success) return { error: 'invalid' };
  const address = cleanUrlContains(String(input.urlContains ?? ''));
  if ('error' in address) return address;
  if (!isThankYouGoal(input.goal)) return { error: 'goal' };
  const fixed = parseFixedValue(input.value, input.currency);
  if (!fixed) return { error: 'value' };

  const supabase = await createClient();
  const fields = {
    url_contains: address.value,
    goal: input.goal,
    value: fixed.value,
    currency: fixed.currency,
  };
  let saved;
  if (input.id) {
    const { data, error } = await supabase
      .from('brand_thank_you_pages')
      .update(fields)
      .eq('id', input.id)
      .eq('brand_id', input.brandId)
      .select(COLUMNS);
    if (error) return { error: writeError(error) };
    // No row changed without an error: the row policy left the person out, or it is gone.
    if (!data || data.length === 0) return { error: 'forbidden' };
    saved = data[0];
  } else {
    const { count, error: countError } = await supabase
      .from('brand_thank_you_pages')
      .select('id', { count: 'exact', head: true })
      .eq('brand_id', input.brandId);
    if (countError) return { error: 'failed' };
    if ((count ?? 0) >= THANK_YOU_PAGE_LIMIT) return { error: 'limit' };
    const { data, error } = await supabase
      .from('brand_thank_you_pages')
      .insert({ brand_id: input.brandId, ...fields })
      .select(COLUMNS)
      .maybeSingle();
    if (error) return { error: writeError(error) };
    if (!data) return { error: 'forbidden' };
    saved = data;
  }

  const { data: conversions, error: applyError } = await supabase.rpc('apply_thank_you_page', {
    p_brand_id: input.brandId,
    p_rule_id: saved.id,
  });
  if (applyError) console.error('[thank-you-pages] counting the past failed', applyError);
  const page = thankYouPageOf(saved, applyError ? 0 : Number(conversions) || 0);
  if (!page) return { error: 'failed' };
  return { page, counted: !applyError };
}

/** Removes a page; its conversions go with it (the table's delete trigger). */
export async function deleteThankYouPage(input: {
  brandId: string;
  id: string;
}): Promise<{ ok: true } | { error: 'invalid' | 'forbidden' | 'failed' }> {
  await assertWritable({ brandId: input.brandId });
  if (!guid.safeParse(input.brandId).success || !guid.safeParse(input.id).success) {
    return { error: 'invalid' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('brand_thank_you_pages')
    .delete()
    .eq('id', input.id)
    .eq('brand_id', input.brandId)
    .select('id');
  if (error) return { error: error.code === '42501' ? 'forbidden' : 'failed' };
  if (!data || data.length === 0) return { error: 'forbidden' };
  return { ok: true };
}
