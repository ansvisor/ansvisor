/**
 * Fill prompt_results.citation_position (00662, #3646) on the answers tracked
 * before it: where the brand's site first appears among each answer's
 * sources, from the stored citations and the brand's domains as they are now
 * (ownCitationPosition, the rule new answers are written with).
 *
 * Run: `node src/scripts/backfill-citation-position.js [--brand <id>] [--since YYYY-MM-DD] [--dry-run]`
 *
 * Every brand by default, a brand at a time and a UTC day at a time, and in a
 * day only the answers that cite the brand (citation_count > 0) and have no
 * rank yet: small, indexed reads and one-row updates, never a long statement.
 * Idempotent and resumable: a written answer leaves the filter, so a run
 * stopped anywhere is run again and goes on where it stopped. An answer whose
 * rank stays null (a domain removed since its count) is read again next time
 * and left as it is. --since starts at that day (e.g. the metric's default
 * windows first: today minus 60 days), --brand narrows to one brand.
 *
 * Reads never wait for this: an answer without a rank is left out of the
 * averages, so the figures cover the answers filled so far.
 */
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import supabaseAdmin from '../config/supabase.js';
import { addDays, dayChunks, resultDayBound } from '../lib/citations-rollups.js';
import { ownCitationPosition } from '../lib/response-parser.js';

const PAGE = 200;
const CONCURRENCY = 10;
const PAUSE_MS = 100;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function parseArgs(argv) {
  const at = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
  const since = at('--since');
  if (since !== null && !/^\d{4}-\d{2}-\d{2}$/.test(since)) {
    throw new Error('--since takes a day as YYYY-MM-DD');
  }
  return { dryRun: argv.includes('--dry-run'), brand: at('--brand'), since };
}

/**
 * The update an answer needs: its rank, or null when it has none to write
 * (no source on the brand's domains now).
 */
export function positionUpdate(row, domains) {
  const position = ownCitationPosition(Array.isArray(row.citations) ? row.citations : [], domains);
  return position === null ? null : { citation_position: position };
}

/** Retry transient network failures: thrown, or an error with no code. */
async function withRetry(fn, label) {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await fn();
      if (result?.error && !result.error.code && attempt < 4) {
        console.warn(`  retry ${attempt}/3 after error in ${label}: ${result.error.message}`);
        await sleep(attempt * 2000);
        continue;
      }
      return result;
    } catch (err) {
      if (attempt >= 4) throw err;
      console.warn(`  retry ${attempt}/3 after error in ${label}: ${err.message}`);
      await sleep(attempt * 2000);
    }
  }
}

async function brandsInScope(brandId) {
  let query = supabaseAdmin.from('brands').select('id, name').order('id');
  if (brandId) query = query.eq('id', brandId);
  const { data, error } = await withRetry(() => query, 'brands');
  if (error) throw new Error(error.message);
  return data ?? [];
}

/** One brand's day: its cited answers with no rank, page by page. */
async function fillDay(brandId, day, domains, opts, totals) {
  // Ids first, so the writes never shift the pages being read.
  const ids = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await withRetry(
      () =>
        supabaseAdmin
          .from('prompt_results')
          .select('id')
          .eq('brand_id', brandId)
          .gte('created_at', `${day}T00:00:00Z`)
          .lt('created_at', `${addDays(day, 1)}T00:00:00Z`)
          .gt('citation_count', 0)
          .is('citation_position', null)
          .order('id', { ascending: true })
          .range(offset, offset + 999),
      'answer ids',
    );
    if (error) throw new Error(error.message);
    ids.push(...(data ?? []).map((r) => r.id));
    if (!data || data.length < 1000) break;
  }
  for (let i = 0; i < ids.length; i += PAGE) {
    const { data: rows, error } = await withRetry(
      () =>
        supabaseAdmin
          .from('prompt_results')
          .select('id, citations')
          .in('id', ids.slice(i, i + PAGE)),
      'answers',
    );
    if (error) throw new Error(error.message);
    for (let j = 0; j < (rows ?? []).length; j += CONCURRENCY) {
      await Promise.all(
        rows.slice(j, j + CONCURRENCY).map(async (row) => {
          const next = positionUpdate(row, domains);
          if (!next) {
            totals.skipped++;
            return;
          }
          if (!opts.dryRun) {
            const { error: updateErr } = await withRetry(
              () =>
                supabaseAdmin
                  .from('prompt_results')
                  .update(next)
                  .eq('id', row.id)
                  .eq('brand_id', brandId)
                  .is('citation_position', null),
              'update',
            );
            if (updateErr) throw new Error(updateErr.message);
          }
          totals.written++;
        }),
      );
    }
    await sleep(PAUSE_MS);
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const brands = await brandsInScope(opts.brand);
  console.log(
    `[citation-position] ${brands.length} brand(s)${opts.dryRun ? ' (dry run)' : ''}${opts.since ? ` from ${opts.since}` : ''}`,
  );
  for (const brand of brands) {
    const { data: domainRows, error } = await withRetry(
      () => supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', brand.id),
      'brand domains',
    );
    // Without its domains every answer would read as uncited: stop, run again later.
    if (error) throw new Error(error.message);
    const domains = (domainRows ?? []).map((d) => d.domain);
    if (domains.length === 0) continue;
    const [first, last] = await Promise.all([
      resultDayBound(brand.id, true),
      resultDayBound(brand.id, false),
    ]);
    if (!first || !last) continue;
    const from = opts.since && opts.since > first ? opts.since : first;
    if (from > last) continue;
    const totals = { written: 0, skipped: 0 };
    for (const [day] of dayChunks(from, last, 1)) {
      await fillDay(brand.id, day, domains, opts, totals);
    }
    console.log(
      `  ${brand.id} ${brand.name ?? ''}: ${totals.written} written, ${totals.skipped} without a source on its domains`,
    );
  }
  console.log('[citation-position] done');
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error('[citation-position] failed:', err);
      process.exit(1);
    },
  );
}
