import { basisOf } from './answer-body.js';
import { audienceFor } from './audiences.js';
import { listAnswers } from './answers.js';
import { needsIn } from './money.js';
import { versionOf } from './read-answer.js';
import { regionsOf, unitId } from './unit.js';

/**
 * How many answers a run would still have to read, for the prompts a model has
 * read already: what it kept costs nothing again (readings.js). A reading for
 * other needs or by another model isn't kept, as in a run; one that a new
 * competitor's name makes a run read again is not told apart here.
 */

const PAGE = 1000;
/** Ids in one read: they travel in the address. */
const CHUNK = 50;

const must = ({ data, error }, what) => {
  if (error) throw new Error(`simulation: ${what} not read: ${error.message}`);
  return data ?? [];
};

/** What each answer was last read for (basisOf), by its id, and the prompts they are of. */
async function readKept(db, brandId, fromDay) {
  const kept = new Map();
  const promptIds = new Set();
  for (let from = 0; ; from += PAGE) {
    const rows = must(
      await db
        .from('simulation_readings')
        .select('result_id, prompt_id, fingerprint')
        .eq('brand_id', brandId)
        .gte('answered_at', `${fromDay}T00:00:00Z`)
        .order('result_id')
        .range(from, from + PAGE - 1),
      'readings',
    );
    for (const row of rows) {
      kept.set(row.result_id, row.fingerprint.split('.')[0]);
      promptIds.add(row.prompt_id);
    }
    if (rows.length < PAGE) return { kept, promptIds: [...promptIds] };
  }
}

/** Those without any text: a run passes over them. */
async function readEmpty(db, brandId, ids) {
  const empty = new Set();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = must(
      await db
        .from('prompt_results')
        .select('id')
        .eq('brand_id', brandId)
        .eq('response', '')
        .in('id', ids.slice(i, i + CHUNK)),
      'empty answers',
    );
    for (const row of rows) empty.add(row.id);
  }
  return empty;
}

/**
 * @param {{ brandId: string, reader: string, fromDay: string, toDay: string }} ask - a run's own days
 * @returns {Promise<Record<string, Record<string, number>>>} the answers left by
 *   unitId() and platform; without the prompts it has read nothing of
 */
export async function answersToRead(db, { brandId, reader, fromDay, toDay }) {
  const { kept, promptIds } = await readKept(db, brandId, fromDay);
  if (!promptIds.length) return {};
  const audiences = must(
    await db.from('simulation_audiences').select('topic_id, needs').eq('brand_id', brandId),
    'audiences',
  );
  const prompts = new Map();
  for (let i = 0; i < promptIds.length; i += CHUNK) {
    const rows = must(
      await db
        .from('prompts')
        .select('id, text, topic_id, regions, prompt_sets!inner(brand_id)')
        .eq('prompt_sets.brand_id', brandId)
        .in('id', promptIds.slice(i, i + CHUNK)),
      'prompts',
    );
    for (const row of rows) prompts.set(row.id, row);
  }
  const bases = new Map();
  for (const p of prompts.values()) {
    const needs = audienceFor(audiences, p.topic_id)?.needs;
    if (!needs) continue;
    for (const region of regionsOf(p))
      bases.set(
        unitId(p.id, region),
        basisOf({ version: versionOf(reader), question: p.text, needs: needsIn(needs, region) }),
      );
  }
  const list = await listAnswers(db, {
    brandId,
    units: [...bases.keys()],
    platforms: [],
    fromDay,
    toDay,
  });
  const unitOf = (a) => unitId(a.prompt_id, a.region);
  const isKept = (a) => kept.get(a.id) === bases.get(unitOf(a));
  const known = new Set(list.filter(isKept).map(unitOf));
  const mine = list.filter((a) => known.has(unitOf(a)));
  const open = mine.filter((a) => !isKept(a));
  const empty = await readEmpty(
    db,
    brandId,
    open.map((a) => a.id),
  );
  const left = {};
  for (const a of mine) {
    const of = (left[unitOf(a)] ??= {});
    of[a.platform] = (of[a.platform] ?? 0) + Number(!isKept(a) && !empty.has(a.id));
  }
  return left;
}
