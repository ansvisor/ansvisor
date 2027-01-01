import supabaseAdmin from '../../config/supabase.js';
import { settlePool } from '../concurrency.js';
import { logger } from '../logger.js';
import { readAnswer, readingJob } from './read-answer.js';
import { ReaderStop } from './reader-stop.js';

/**
 * Keeps what the AI answers say (simulation_readings, 00813). An answer is
 * read by the model once: one already read is left alone, and one that says
 * the same as an earlier answer takes over its reading. An answer whose needs
 * changed is read again, and so is one that another model read.
 */

/** Model calls at once, well inside the key's output tokens a minute. */
const AT_ONCE = 4;
/** Failures in a row after which the provider is taken to be down. */
const GIVE_UP_AFTER = 5;
/** Ids in one read: they travel in the address. */
const CHUNK = 100;

async function readBy(db, brandId, column, values) {
  const rows = [];
  for (let i = 0; i < values.length; i += CHUNK) {
    const { data, error } = await db
      .from('simulation_readings')
      .select('result_id, fingerprint, brands')
      .eq('brand_id', brandId)
      .in(column, values.slice(i, i + CHUNK));
    if (error) throw new Error(`simulation readings not read: ${error.message}`);
    rows.push(...(data ?? []));
  }
  return rows;
}

/**
 * @param {object} input
 * @param {{ id: string, brandName: string, aliases?: string[], domains?: string[] }} input.brand
 * @param {object[]} input.competitors - as loadTrackedCompetitors gives them
 * @param {Array<{ result: { id: string, prompt_id: string, platform: string, created_at: string,
 *   response: string, citations?: object[] }, question: string, needs: object[] }>} input.answers
 *   the brand's own answers, each with its prompt and its audience's needs
 * @param {string} [input.reader] - the workspace's own model (reader.js); none for ours
 * @param {number} [input.limit] - model calls at most
 * @param {object} [deps]
 * @param {(usage: object, modelId: string) => void} [deps.onUsage] - each model call's tokens
 * @returns {Promise<{ kept: number, reused: number, read: number, failed: number, left: number,
 *   brands: Map<string, object[]> }>} `brands`: what each answer says, by result id;
 *   `kept`: read before; `left`: not read, over the limit or after giving up
 */
export async function keepReadings(
  { brand, competitors, answers, reader, limit = Infinity },
  { db = supabaseAdmin, read = readAnswer, onUsage } = {},
) {
  const readings = new Map();
  const count = { kept: 0, reused: 0, read: 0, failed: 0, left: 0 };
  const jobs = answers.map((a) => ({
    result: a.result,
    job: readingJob({ ...a, brand, competitors, reader }),
  }));

  const had = await readBy(
    db,
    brand.id,
    'result_id',
    jobs.map((j) => j.result.id),
  );
  const before = new Map(had.map((r) => [r.result_id, r]));
  const open = [];
  for (const j of jobs) {
    const row = before.get(j.result.id);
    if (row?.fingerprint === j.job.fingerprint) readings.set(j.result.id, row.brands);
    else open.push(j);
  }
  count.kept = jobs.length - open.length;

  const save = async (items, brands, reused) => {
    const rows = items.map(({ result, job }, i) => ({
      result_id: result.id,
      brand_id: brand.id,
      prompt_id: result.prompt_id,
      platform: result.platform,
      answered_at: result.created_at,
      brands,
      fingerprint: job.fingerprint,
      reused: reused || i > 0,
    }));
    const { error } = await db
      .from('simulation_readings')
      .upsert(rows, { onConflict: 'result_id' });
    if (error) throw new Error(`simulation readings not saved: ${error.message}`);
    for (const { result } of items) readings.set(result.id, brands);
  };

  /** The answers that say the same, together: one reading serves them all. */
  const alike = new Map();
  for (const item of open) {
    const key = item.job.fingerprint;
    alike.set(key, [...(alike.get(key) ?? []), item]);
  }
  for (const row of await readBy(db, brand.id, 'fingerprint', [...alike.keys()])) {
    const items = alike.get(row.fingerprint);
    if (!items) continue;
    await save(items, row.brands, true);
    count.reused += items.length;
    alike.delete(row.fingerprint);
  }

  const groups = [...alike.values()];
  const now = groups.slice(0, Math.max(0, limit));
  for (const items of groups.slice(now.length)) count.left += items.length;

  let failures = 0;
  /** Why no more may be asked at all (reader.js). */
  let halt = null;
  await settlePool(now, AT_ONCE, async (items) => {
    if (halt || failures >= GIVE_UP_AFTER) {
      count.left += items.length;
      return;
    }
    try {
      const { brands, usage, modelId } = await read(items[0].job);
      if (usage) onUsage?.(usage, modelId);
      if (!brands) throw new Error("the model's notes can't be used");
      await save(items, brands, false);
      count.read += 1;
      count.reused += items.length - 1;
      failures = 0;
    } catch (err) {
      if (err instanceof ReaderStop) {
        halt = err;
        return;
      }
      failures += 1;
      count.failed += items.length;
      logger.warn({ err, brandId: brand.id, resultId: items[0].result.id }, 'answer not read');
    }
  });
  if (halt) throw halt;
  return { ...count, brands: readings };
}
