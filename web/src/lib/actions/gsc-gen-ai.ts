'use server';

import { z } from 'zod';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';
import { dbClient } from '@/lib/supabase/scoped';
import { sessionActorId } from '@/lib/activity-log/record';
import { logAfterAnswer, logImport } from '@/lib/activity-log/usage';
import { isManager } from '@/lib/session-role';
import { utcDay } from '@/lib/dates';
import { GSC_GEN_AI_MAX_DAYS, GSC_GEN_AI_MAX_PAGES } from '@/lib/gsc-gen-ai-import';
import type { TrafficDateWindow } from '@/lib/actions/traffic';

/**
 * Search Console's Generative AI report on AI Traffic › Google Search
 * (00583): clicks and impressions in Google's AI Overviews and AI Mode, one
 * total, from exports a brand's admin or manager uploads. The browser reads
 * the file (lib/gsc-gen-ai-import.ts); saving goes through import_gsc_gen_ai
 * as the person, which checks their role and brand access itself.
 */

export type GscGenAiSaveResult =
  | { ok: true; days: number; pages: number; periodStart: string; periodEnd: string }
  | { ok: false; error: 'invalid' | 'forbidden' | 'failed' };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const n = z.number().int().min(0).max(2_000_000_000);
const saveInput = z.object({
  days: z
    .array(z.object({ date: day, clicks: n, impressions: n }))
    .min(1)
    .max(GSC_GEN_AI_MAX_DAYS),
  pages: z
    .array(z.object({ page: z.string().min(1).max(2048), clicks: n, impressions: n }))
    .max(GSC_GEN_AI_MAX_PAGES),
});

/** Saves an uploaded export for the brand: its days are added, its pages replace the last ones. */
export async function saveGscGenAiUpload(
  brandId: string,
  rows: { days: unknown; pages: unknown },
): Promise<GscGenAiSaveResult> {
  await assertWritable({ brandId });
  const parsed = saveInput.safeParse(rows);
  if (!z.guid().safeParse(brandId).success || !parsed.success)
    return { ok: false, error: 'invalid' };
  const supabase = await createClient();
  if (!(await isManager(supabase))) return { ok: false, error: 'forbidden' };
  const { data, error } = await supabase.rpc('import_gsc_gen_ai', {
    p_brand_id: brandId,
    p_days: parsed.data.days,
    p_pages: parsed.data.pages,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, error: 'forbidden' };
    console.error('[gsc-gen-ai] import failed', error.message);
    return { ok: false, error: 'failed' };
  }
  const result = (data ?? {}) as Record<string, unknown>;
  const days = Number(result.days) || 0;
  const pages = Number(result.pages) || 0;
  noteGscImport(supabase, brandId, days + pages);
  return {
    ok: true,
    days,
    pages,
    periodStart: String(result.periodStart ?? ''),
    periodEnd: String(result.periodEnd ?? ''),
  };
}

/** The upload in the activity log (#3891): its rows, in the brand's own workspace, read as the person. */
function noteGscImport(
  supabase: Awaited<ReturnType<typeof createClient>>,
  brandId: string,
  rows: number,
): void {
  logAfterAnswer(async () => {
    try {
      const [userId, { data }] = await Promise.all([
        sessionActorId(supabase),
        supabase.from('brands').select('organization_id').eq('id', brandId).maybeSingle(),
      ]);
      const organizationId = data?.organization_id as string | undefined;
      if (!userId || !organizationId) return;
      await logImport({ organizationId, brandId, userId, kind: 'search_console', rows });
    } catch (err) {
      console.error('Activity log: could not write an import:', err);
    }
  });
}

export interface GscGenAiTotals {
  clicks: number;
  impressions: number;
}

export interface TrafficGoogleGenAi {
  /** The brand's latest upload; null before the first. */
  upload: {
    periodStart: string;
    periodEnd: string;
    importedAt: string;
  } | null;
  /** The first and last day the brand has numbers for; null with none. */
  firstDay: string | null;
  lastDay: string | null;
  /** The range's days that have numbers, oldest first. */
  days: { day: string; clicks: number; impressions: number }[];
  /** The range's totals, over the days that have numbers. */
  totals: GscGenAiTotals;
  /** The same-length period before, when every one of its days has numbers; else null. */
  prev: GscGenAiTotals | null;
  /** The latest upload's pages, most impressions first (its own period, not the range). */
  pages: { page: string; clicks: number; impressions: number }[];
}

const DAY_MS = 86_400_000;
const shift = (d: string, days: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The Generative AI report's numbers for the range, and the latest upload's top pages. */
export async function getTrafficGoogleGenAi(
  brandId: string,
  window: TrafficDateWindow,
  pageLimit = 10,
): Promise<TrafficGoogleGenAi> {
  const supabase = await dbClient();
  const [upload, bounds, pages] = await Promise.all([
    supabase
      .from('gsc_gen_ai_imports')
      .select('period_start, period_end, imported_at')
      .eq('brand_id', brandId)
      .maybeSingle(),
    Promise.all([
      supabase
        .from('gsc_gen_ai_daily')
        .select('date')
        .eq('brand_id', brandId)
        .order('date', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('gsc_gen_ai_daily')
        .select('date')
        .eq('brand_id', brandId)
        .order('date', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]),
    supabase
      .from('gsc_gen_ai_pages')
      .select('page, clicks, impressions')
      .eq('brand_id', brandId)
      .order('impressions', { ascending: false })
      .order('clicks', { ascending: false })
      .limit(Math.min(Math.max(1, pageLimit), 50)),
  ]);
  if (upload.error) throw new Error(upload.error.message);
  if (pages.error) throw new Error(pages.error.message);
  const firstDay = bounds[0].data?.date ?? null;
  const lastDay = bounds[1].data?.date ?? null;

  const until = utcDay(window.dateTo) ?? new Date().toISOString().slice(0, 10);
  const since = utcDay(window.dateFrom) ?? firstDay ?? until;
  const length = Math.round((Date.parse(until) - Date.parse(since)) / DAY_MS) + 1;
  const prevSince = shift(since, -length);

  let days: TrafficGoogleGenAi['days'] = [];
  let prev: GscGenAiTotals | null = null;
  if (firstDay) {
    const { data, error } = await supabase
      .from('gsc_gen_ai_daily')
      .select('date, clicks, impressions')
      .eq('brand_id', brandId)
      .gte('date', window.dateFrom ? prevSince : since)
      .lte('date', until)
      .order('date', { ascending: true })
      .limit(2 * GSC_GEN_AI_MAX_DAYS);
    if (error) throw new Error(error.message);
    const rows = (data ?? []).map((r) => ({
      day: r.date,
      clicks: Number(r.clicks) || 0,
      impressions: Number(r.impressions) || 0,
    }));
    days = rows.filter((r) => r.day >= since);
    const before = rows.filter((r) => r.day < since);
    // Compared only when the period before is whole: an upload that starts
    // inside it would make the change look bigger than it is.
    if (window.dateFrom && before.length === length) prev = sum(before);
  }

  return {
    upload: upload.data
      ? {
          periodStart: upload.data.period_start,
          periodEnd: upload.data.period_end,
          importedAt: upload.data.imported_at,
        }
      : null,
    firstDay,
    lastDay,
    days,
    totals: sum(days),
    prev,
    pages: (pages.data ?? []).map((p) => ({
      page: p.page,
      clicks: Number(p.clicks) || 0,
      impressions: Number(p.impressions) || 0,
    })),
  };
}

function sum(rows: { clicks: number; impressions: number }[]): GscGenAiTotals {
  return rows.reduce(
    (t, r) => ({ clicks: t.clicks + r.clicks, impressions: t.impressions + r.impressions }),
    { clicks: 0, impressions: 0 },
  );
}
