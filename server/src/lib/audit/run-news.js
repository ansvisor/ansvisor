/**
 * What an auto-audit run found that the run before it didn't (SA-006): the
 * Audit page's red dot and the e-mail after a run both read it here.
 */

import supabaseAdmin from '../../config/supabase.js';
import { AUTO_AUDIT } from './auto-audit.js';

/**
 * The checks whose new failure counts as critical news: AI crawlers blocked
 * in robots.txt, structured data that doesn't parse, and a canonical pointing
 * at a page that is noindex, missing or elsewhere.
 */
export const CRITICAL_SIGNALS = Object.freeze(['ai-bot-access', 'json-ld-validity', 'canonical']);

/** Runs a look back covers, newest first. */
export const LATEST_RUNS_READ = 5;

/** Audits whose failed checks one read asks for: about 15 each, under the 1,000 a read returns. */
export const FAILS_CHUNK = 50;

/** Rows for the given audit ids, read a chunk of ids at a time by `query`. */
export async function readByAuditIds(ids, chunkSize, query) {
  const chunks = [];
  for (let i = 0; i < ids.length; i += chunkSize) chunks.push(ids.slice(i, i + chunkSize));
  const results = await Promise.all(chunks.map(query));
  const rows = [];
  for (const { data, error } of results) {
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  return rows;
}

/** The critical checks failing now that none of the run before failed. */
export function newCriticalSignals(failingNow, failingBefore) {
  const before = new Set(failingBefore);
  return [...new Set(failingNow)].filter(
    (key) => CRITICAL_SIGNALS.includes(key) && !before.has(key),
  );
}

/**
 * Each brand's news from a finished run: its new critical checks (every one,
 * with no run before), and whether none of its pages could be audited while
 * the run before could audit some. A site that stays unreachable, or a check
 * that keeps failing, is news once.
 *
 * @param {{ orgId: string, runId: string, audits: Array<{ id: string, brand_id: string, status: string }>, now?: Date }} run
 * @returns {Promise<Map<string, { newCritical: string[], unreachable: boolean }>>}
 */
export async function runNews({ orgId, runId, audits, now = new Date() }) {
  const since = new Date(now.getTime() - AUTO_AUDIT.freshDays * 24 * 60 * 60 * 1000);
  const { data: earlier, error } = await supabaseAdmin
    .from('site_audit_auto_runs')
    .select('id, audit_ids')
    .eq('organization_id', orgId)
    .neq('id', runId)
    .gte('started_at', since.toISOString())
    .order('started_at', { ascending: false })
    .limit(LATEST_RUNS_READ);
  if (error) throw new Error(error.message);

  const earlierIds = [...new Set((earlier ?? []).flatMap((r) => r.audit_ids ?? []))];
  const earlierAudits = await readByAuditIds(earlierIds, 100, (chunk) =>
    supabaseAdmin.from('site_audits').select('id, brand_id, status').in('id', chunk),
  );
  const earlierById = new Map(earlierAudits.map((a) => [a.id, a]));
  const completed = (rows) => rows.filter((a) => a.status === 'completed').map((a) => a.id);

  const byBrand = new Map();
  for (const brandId of new Set(audits.map((a) => a.brand_id))) {
    const own = audits.filter((a) => a.brand_id === brandId);
    // The latest earlier run that audited this brand's pages.
    const before = (earlier ?? [])
      .map((r) => (r.audit_ids ?? []).map((id) => earlierById.get(id)).filter(Boolean))
      .map((rows) => rows.filter((a) => a.brand_id === brandId))
      .find((rows) => rows.length > 0);
    byBrand.set(brandId, {
      own,
      now: completed(own),
      before: completed(before ?? []),
      wasUnreachable: Boolean(before) && before.every((a) => a.status === 'failed'),
    });
  }

  const ids = [...byBrand.values()].flatMap((b) => [...b.now, ...b.before]);
  const fails = await readByAuditIds(ids, FAILS_CHUNK, (chunk) =>
    supabaseAdmin
      .from('audit_signal_results')
      .select('audit_id, signal_key')
      .in('audit_id', chunk)
      .eq('status', 'fail')
      .in('signal_key', CRITICAL_SIGNALS),
  );
  const signalsOf = (auditIds) => {
    const set = new Set(auditIds);
    return fails.filter((f) => set.has(f.audit_id)).map((f) => f.signal_key);
  };

  return new Map(
    [...byBrand].map(([brandId, b]) => [
      brandId,
      {
        newCritical: newCriticalSignals(signalsOf(b.now), signalsOf(b.before)),
        unreachable: b.own.every((a) => a.status === 'failed') && !b.wasUnreachable,
      },
    ]),
  );
}
