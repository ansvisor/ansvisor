/**
 * Analyse again the answers saved as neutral because their sentiment
 * analysis failed. From 12 Dec 2026 the sentiment models failed on every
 * answer, and tracking (analyzeSentimentAI, sentiment.js) saved each answer
 * naming a brand as neutral: Net sentiment read 0, and those answers'
 * visibility scores lost the positive bonus. Started by Ansvisor staff from
 * the Sentiment page, as a job in this server (sentiment-repair-job.js), or
 * from a shell (scripts/reanalyze-sentiment.js); both run run() below.
 *
 * Which answers: answers naming the brand (mention_count > 0) still saved as
 * neutral, created in a range of UTC days, of every brand but the demo ones.
 * Real neutrals are among them: they come back neutral and stay as they are.
 * An answer a person corrected (sentiment_overrides, 00160) keeps that
 * verdict and is skipped.
 *
 * Each answer is analysed as tracking analyses it (analyzeSentimentStrict:
 * the brand's name, domains and other names), except that a failure is
 * reported rather than read as neutral: the answer is left untouched and
 * counted. The run stops when its first answers all fail (the models still
 * fail) or FAILS_IN_A_ROW fail in a row. A new verdict writes the answer's
 * sentiment, and its visibility score with the sentiment bonus swapped
 * (rescoreForSentiment, response-parser.js), only while it is still neutral.
 * A dry run only counts: no model call, no write.
 *
 * In chunks: a brand at a time, a UTC day at a time, at most `maxCalls`
 * answers per run. Once a brand's days are done, or the run stops in them,
 * its rollups for the days it wrote are refreshed as for answers outside a
 * run (refreshBrandDays): Visibility, Mentions, Perception and Lost this week
 * show the repaired answers. Lost's 30 days follow at the nightly sweep.
 *
 * Resumable and idempotent: a changed answer leaves the filter, and the
 * progress kept, per brand, has the days finished (every answer analysed,
 * the rollups refreshed), which a run again skips; the answers that came back
 * neutral on a day not finished yet, which are not sent again; and the days
 * written whose rollups are still to refresh. Today is never finished, as its
 * answers are still arriving.
 *
 * Its lines give counts, brand ids and names, never an answer's text.
 */

import { rescoreForSentiment } from './response-parser.js';

export const DEFAULT_MAX_CALLS = 2000;

/** Answers analysed at once. */
export const CONCURRENCY = 5;
/** The run's first answers that, all failed, stop it: the models still fail. */
export const FIRST_FAILS = 5;
/** Failures in a row that stop the run once some analyses have succeeded. */
export const FAILS_IN_A_ROW = 25;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `text` is a real UTC day written 'YYYY-MM-DD'. */
export function isUtcDay(text) {
  if (typeof text !== 'string' || !DAY.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

/** The UTC day `n` days after `day` (both 'YYYY-MM-DD'). */
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Every UTC day from `from` through `to`. */
export function dayRange(from, to) {
  const days = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The progress kept for a brand, made empty where there is none. */
function brandProgress(state, brandId) {
  state.brands ??= {};
  state.brands[brandId] ??= { done: [], neutral: {}, unrefreshed: [] };
  const kept = state.brands[brandId];
  kept.done ??= [];
  kept.neutral ??= {};
  kept.unrefreshed ??= [];
  return kept;
}

/** The first line of an error, for the summary. */
const errorLine = (err) => String(err?.message ?? err).split('\n')[0];

/**
 * Analyse again the neutral answers naming each brand, in the range, and
 * write the new verdicts. `deps`:
 *   - `store`: the database (supabaseStore below)
 *   - `analyze(text, brandInfo)`: analyzeSentimentStrict, throwing on failure
 *   - `progress`: `load()`, and `save(state, totals)` after each batch and
 *     each brand, with the totals so far (scripts/reanalyze-sentiment.js
 *     keeps the state in a file, sentiment-repair-job.js in memory)
 *   - `log(line)`, and `now()` for today's UTC day
 * Returns the counts, with `stopped`: null, 'cap' or 'failing'.
 */
export async function run(opts, { store, analyze, progress, log, now = Date.now }) {
  const today = new Date(now()).toISOString().slice(0, 10);
  const days = dayRange(opts.from, opts.to);
  // Read on a dry run too, which then counts what a run would do; never written there.
  const state = await progress.load();
  const totals = {
    brands: 0,
    toCheck: 0,
    checked: 0,
    positive: 0,
    negative: 0,
    unchanged: 0,
    failed: 0,
    corrected: 0,
    movedMeanwhile: 0,
    daysSkipped: 0,
    refreshFailed: 0,
    stopped: null,
    lastError: null,
  };
  let succeeded = 0;
  let failsInARow = 0;

  log(
    `Re-analysing neutral answers naming the brand, ${opts.from} → ${opts.to} (UTC)` +
      `${opts.brandId ? `, brand ${opts.brandId}` : ''}` +
      (opts.dryRun ? ' — DRY RUN: no model call, no write' : `, at most ${opts.maxCalls} calls`),
  );

  /** Analyses one answer: its new verdict, or the failure. Never throws. */
  async function analyseRow(row, brandInfo) {
    try {
      const result = await analyze(row.response, brandInfo);
      if (!['positive', 'neutral', 'negative'].includes(result?.sentiment)) {
        throw new Error(`Unexpected sentiment: ${JSON.stringify(result?.sentiment)}`);
      }
      return { row, sentiment: result.sentiment };
    } catch (err) {
      return { row, error: errorLine(err) };
    }
  }

  /** Whether the run must stop: the models fail, or the cap is reached. */
  function shouldStop(calls) {
    if (failsInARow > 0) {
      const firstAllFailed = succeeded === 0 && calls >= Math.min(FIRST_FAILS, opts.maxCalls);
      if (firstAllFailed || failsInARow >= FAILS_IN_A_ROW) return 'failing';
    }
    return calls >= opts.maxCalls ? 'cap' : null;
  }

  for (const brand of await store.brands(opts.brandId)) {
    if (totals.stopped) break;
    if (brand.is_demo) {
      if (opts.brandId) log(`  ${brand.id} (${brand.name}): a demo brand, skipped`);
      continue;
    }
    // Staff turned its sentiment off (00622): its answers stay neutral.
    if (brand.sentiment_enabled === false) {
      if (opts.brandId) log(`  ${brand.id} (${brand.name}): sentiment is off, skipped`);
      continue;
    }
    const kept = brandProgress(state, brand.id);
    const finished = new Set(kept.done);
    const open = days.filter((day) => !finished.has(day));
    totals.daysSkipped += days.length - open.length;
    if (open.length === 0) continue;
    // One cheap count first: most brands have nothing to repair.
    const waiting = await store.countCandidates(brand.id, open[0], addDays(open.at(-1), 1));
    if (waiting === 0 && kept.unrefreshed.length === 0) continue;

    const brandInfo = opts.dryRun ? null : await store.brandInfo(brand);
    const completeDays = [];
    /** A dry run's counts per day, as one line per brand. */
    const counted = [];
    let brandTodo = 0;
    for (const day of open) {
      if (totals.stopped) break;
      // Listed before any is written: a written answer leaves the filter.
      const ids = await store.candidateIds(brand.id, day);
      const neutral = new Set(kept.neutral[day] ?? []);
      let todo = ids.filter((id) => !neutral.has(id));
      const corrected = todo.length ? await store.corrected(todo) : new Set();
      todo = todo.filter((id) => !corrected.has(id));
      totals.corrected += corrected.size;
      totals.toCheck += todo.length;
      brandTodo += todo.length;
      if (opts.dryRun) {
        if (todo.length) counted.push(`${day} ${todo.length}`);
        continue;
      }

      const day0 = { checked: 0, positive: 0, negative: 0, unchanged: 0, failed: 0 };
      let taken = 0;
      while (taken < todo.length) {
        const room = Math.min(CONCURRENCY, opts.maxCalls - totals.checked);
        const batch = await store.rows(todo.slice(taken, taken + room));
        taken += room;
        const outcomes = await Promise.all(batch.map((row) => analyseRow(row, brandInfo)));
        for (const outcome of outcomes) {
          totals.checked++;
          day0.checked++;
          if (outcome.error) {
            totals.failed++;
            day0.failed++;
            failsInARow++;
            totals.lastError = outcome.error;
            continue;
          }
          succeeded++;
          failsInARow = 0;
          const { row, sentiment } = outcome;
          if (sentiment === 'neutral') {
            totals.unchanged++;
            day0.unchanged++;
            neutral.add(row.id);
            continue;
          }
          const visibilityScore = rescoreForSentiment(
            row.visibility_score,
            row.mention_count,
            'neutral',
            sentiment,
          );
          if (await store.write(row.id, sentiment, visibilityScore)) {
            totals[sentiment]++;
            day0[sentiment]++;
            if (!kept.unrefreshed.includes(day)) kept.unrefreshed.push(day);
          } else {
            // Changed since it was listed (a person's correction): left as it is.
            totals.movedMeanwhile++;
          }
        }
        kept.neutral[day] = [...neutral];
        await progress.save(state, totals);
        totals.stopped = shouldStop(totals.checked);
        if (totals.stopped) break;
      }
      if (day0.checked) {
        log(
          `  ${brand.id} (${brand.name}) ${day}: ${day0.checked} analysed — ` +
            `${day0.positive} to positive, ${day0.negative} to negative, ` +
            `${day0.unchanged} still neutral, ${day0.failed} failed`,
        );
      }
      // Finished: every answer analysed. Today's answers are still arriving.
      if (taken >= todo.length && day0.failed === 0 && day < today) completeDays.push(day);
    }
    if (brandTodo) totals.brands++;
    if (opts.dryRun) {
      if (counted.length) {
        log(`  ${brand.id} (${brand.name}): ${brandTodo} to analyse (${counted.join(', ')})`);
      }
      continue;
    }

    // The brand's written days, into its rollups: as answers outside a run are.
    if (kept.unrefreshed.length) {
      const sorted = [...kept.unrefreshed].sort();
      const done = await store.refresh(brand.id, sorted[0], sorted.at(-1));
      if (done.insights && done.citations && done.mentions) {
        log(`  ${brand.id} (${brand.name}): rollups refreshed, ${sorted[0]} → ${sorted.at(-1)}`);
        kept.unrefreshed = [];
      } else {
        totals.refreshFailed++;
        log(
          `  ${brand.id} (${brand.name}): rollups NOT refreshed (${JSON.stringify(done)}); ` +
            'run again to retry',
        );
      }
    }
    for (const day of completeDays) {
      if (kept.unrefreshed.includes(day)) continue;
      kept.done.push(day);
      delete kept.neutral[day];
    }
    await progress.save(state, totals);
  }

  report(totals, opts, log, succeeded);
  return totals;
}

function report(totals, opts, log, succeeded) {
  if (opts.dryRun) {
    log(
      `Dry run: ${totals.toCheck} answer(s) to analyse across ${totals.brands} brand(s); ` +
        `${totals.corrected} corrected by a person (skipped); ` +
        `${totals.daysSkipped} brand-day(s) already finished. Nothing analysed or written.`,
    );
    return;
  }
  log(
    `Answers checked: ${totals.checked} — changed: ${totals.positive + totals.negative} ` +
      `(to positive ${totals.positive}, to negative ${totals.negative}), ` +
      `unchanged (still neutral): ${totals.unchanged}, failed (left as they are): ${totals.failed}`,
  );
  log(
    `Skipped: ${totals.corrected} corrected by a person, ${totals.movedMeanwhile} changed ` +
      `meanwhile, ${totals.daysSkipped} brand-day(s) finished before. ` +
      `Brands with answers to analyse: ${totals.brands}.`,
  );
  if (totals.refreshFailed) {
    log(`${totals.refreshFailed} brand(s) whose rollups did not refresh: run again to retry.`);
  }
  if (totals.stopped === 'failing') {
    const what =
      succeeded === 0
        ? `the first ${totals.checked} analyses all failed, so the sentiment models still fail`
        : `${FAILS_IN_A_ROW} analyses failed in a row, so the sentiment models fail again`;
    log(
      `STOPPED: ${what} (last error: ${totals.lastError}). Failed answers were left as they ` +
        'are. Check DECIDER_PROVIDER, SENTIMENT_MODEL and their keys, then run again.',
    );
  } else if (totals.stopped === 'cap') {
    log(
      `Stopped at the cap of ${opts.maxCalls} answers. Run again to go on: ` +
        'finished brand-days are skipped.',
    );
  } else if (totals.failed) {
    log(`${totals.failed} answer(s) failed: run again to retry them.`);
  } else {
    log('Done.');
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A read or write, retried on a network error (thrown, or returned with no
 * code); any other error is thrown. `fn` builds its query each time.
 */
async function withRetry(fn) {
  for (let attempt = 1; ; attempt++) {
    let result;
    try {
      result = await fn();
    } catch (err) {
      if (attempt >= 4) throw err;
      await sleep(attempt * 2000);
      continue;
    }
    if (!result?.error) return result;
    if (result.error.code || attempt >= 4) throw new Error(result.error.message);
    await sleep(attempt * 2000);
  }
}

/** Rows per page of a listing. */
const PAGE = 1000;
/** Ids per `.in()` filter (chunked-in.js). */
const IN_CHUNK = 100;

/**
 * The database behind run(), through the service client. Every read is a
 * brand's, on the brand and date index.
 */
export function supabaseStore(db, { readBrandAliases, refreshBrandDays }) {
  /** The neutral answers naming the brand from `from` until `until` (UTC days). */
  const candidates = (query, brandId, from, until) =>
    query
      .eq('brand_id', brandId)
      .eq('sentiment', 'neutral')
      .gt('mention_count', 0)
      .gte('created_at', `${from}T00:00:00Z`)
      .lt('created_at', `${until}T00:00:00Z`);

  return {
    async brands(brandId) {
      const all = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data } = await withRetry(() => {
          const query = db.from('brands').select('id, name, is_demo, sentiment_enabled');
          return (brandId ? query.eq('id', brandId) : query)
            .order('id', { ascending: true })
            .range(offset, offset + PAGE - 1);
        });
        all.push(...(data ?? []));
        if (!data || data.length < PAGE) break;
      }
      if (brandId && all.length === 0) throw new Error(`No brand ${brandId}`);
      return all;
    },

    async countCandidates(brandId, from, until) {
      const { count } = await withRetry(() =>
        candidates(
          db.from('prompt_results').select('id', { count: 'exact', head: true }),
          brandId,
          from,
          until,
        ),
      );
      return count ?? 0;
    },

    /** As tracking reads it (tracking-worker.js): its name, domains and other names. */
    async brandInfo(brand) {
      const [{ data: domains }, aliases] = await Promise.all([
        withRetry(() => db.from('brand_domains').select('domain').eq('brand_id', brand.id)),
        readBrandAliases(brand.id),
      ]);
      return { brandName: brand.name, domains: (domains ?? []).map((d) => d.domain), aliases };
    },

    async candidateIds(brandId, day) {
      const ids = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data } = await withRetry(() =>
          candidates(db.from('prompt_results').select('id'), brandId, day, addDays(day, 1))
            .order('id', { ascending: true })
            .range(offset, offset + PAGE - 1),
        );
        ids.push(...(data ?? []).map((r) => r.id));
        if (!data || data.length < PAGE) break;
      }
      return ids;
    },

    async corrected(ids) {
      const found = new Set();
      for (let i = 0; i < ids.length; i += IN_CHUNK) {
        const { data } = await withRetry(() =>
          db
            .from('sentiment_overrides')
            .select('result_id')
            .in('result_id', ids.slice(i, i + IN_CHUNK)),
        );
        for (const r of data ?? []) found.add(r.result_id);
      }
      return found;
    },

    async rows(ids) {
      if (ids.length === 0) return [];
      const { data } = await withRetry(() =>
        db
          .from('prompt_results')
          .select('id, response, mention_count, visibility_score')
          .in('id', ids)
          .eq('sentiment', 'neutral')
          .not('response', 'is', null),
      );
      return data ?? [];
    },

    /** Writes the verdict while the answer is still neutral; whether it did. */
    async write(id, sentiment, visibilityScore) {
      const { data } = await withRetry(() =>
        db
          .from('prompt_results')
          .update({ sentiment, visibility_score: visibilityScore })
          .eq('id', id)
          .eq('sentiment', 'neutral')
          .select('id'),
      );
      return (data ?? []).length > 0;
    },

    refresh: (brandId, from, to) => refreshBrandDays(brandId, from, to),
  };
}
