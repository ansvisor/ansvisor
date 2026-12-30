import supabaseAdmin from '../../config/supabase.js';
import { writeAudience } from './write-audience.js';

/**
 * Keeps a brand's simulation audiences (simulation_audiences, 00813): its own
 * and one for each topic that has chosen prompts. One a person changed is
 * never written over.
 */

/** Audiences written at the same time. */
const AT_ONCE = 4;

const COLUMNS = 'id, topic_id, needs, personas, choice, edited_at';

export async function readAudiences(brandId, { db = supabaseAdmin } = {}) {
  const { data, error } = await db
    .from('simulation_audiences')
    .select(COLUMNS)
    .eq('brand_id', brandId);
  if (error) throw new Error(`simulation audiences not read: ${error.message}`);
  return data ?? [];
}

/** A prompt's audience: its topic's, else the brand's own; null without either. */
export function audienceFor(audiences, topicId) {
  return (
    (topicId && audiences.find((a) => a.topic_id === topicId)) ||
    audiences.find((a) => a.topic_id === null) ||
    null
  );
}

/**
 * Saves a proposal. False when a person changed the audience in the meantime,
 * or someone else's proposal came first: theirs stays.
 */
async function saveAudience(db, brandId, topicId, had, audience) {
  if (had) {
    const { data, error } = await db
      .from('simulation_audiences')
      .update(audience)
      .eq('id', had.id)
      .eq('brand_id', brandId)
      .is('edited_at', null)
      .select('id');
    if (error) throw new Error(`simulation audience not saved: ${error.message}`);
    return data.length > 0;
  }
  const { error } = await db
    .from('simulation_audiences')
    .insert({ brand_id: brandId, topic_id: topicId, ...audience });
  if (error?.code === '23505') return false;
  if (error) throw new Error(`simulation audience not saved: ${error.message}`);
  return true;
}

/**
 * Writes the audiences that are missing: the brand's own, from all of its
 * chosen prompts, and each topic's. With `again` (a topic's id, or null for
 * the brand's own), that one alone is proposed anew.
 *
 * @param {object} input
 * @param {{ id: string, name: string }} input.brand
 * @param {Array<{ text: string, topic: { id: string, name: string } | null }>} input.prompts
 * @param {string[]} [input.rivals]
 * @param {string | null} [input.again]
 * @param {object} [deps]
 * @param {(usage: object, modelId: string) => void} [deps.onUsage]
 * @returns {Promise<{ written: number, unusable: number, audiences: object[] }>}
 */
export async function ensureAudiences(
  { brand, prompts, rivals = [], again },
  { db = supabaseAdmin, write = writeAudience, onUsage } = {},
) {
  const had = await readAudiences(brand.id, { db });
  const wanted = new Map([[null, { topic: null, questions: prompts.map((p) => p.text) }]]);
  for (const { text, topic } of prompts) {
    if (!topic) continue;
    const entry = wanted.get(topic.id) ?? { topic, questions: [] };
    entry.questions.push(text);
    wanted.set(topic.id, entry);
  }

  const due = [...wanted]
    .map(([topicId, entry]) => ({
      topicId,
      ...entry,
      row: had.find((a) => a.topic_id === topicId),
    }))
    .filter(({ topicId, questions, row }) => {
      if (!questions.length) return false;
      return again === undefined ? !row : again === topicId && !row?.edited_at;
    });

  const count = { written: 0, unusable: 0 };
  const writeOne = async ({ topicId, topic, questions, row }) => {
    const { audience, usage, modelId } = await write({ brand, topic, questions, rivals });
    if (usage) onUsage?.(usage, modelId);
    if (!audience) count.unusable += 1;
    else if (await saveAudience(db, brand.id, topicId, row, audience)) count.written += 1;
  };
  for (let i = 0; i < due.length; i += AT_ONCE) {
    // The others of its group are saved before a failed one ends the job.
    const done = await Promise.allSettled(due.slice(i, i + AT_ONCE).map(writeOne));
    const failed = done.find((d) => d.status === 'rejected');
    if (failed) throw failed.reason;
  }
  return { ...count, audiences: count.written ? await readAudiences(brand.id, { db }) : had };
}
