import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { promptsFromTopicsSchema } from './brand-setup-input.js';
import { suggestionStageSchema } from './suggestion-funnel-stage.js';

/**
 * "By topic" on Prompt Suggestions, at a topic's scale (the owner,
 * 2026-12-11): one topic may track 100, 200 or 500 prompts, so adding
 * prompts never needs a new topic, and each run has to bring fresh ones.
 * The person picks 5, 10 or 25 prompts a topic; the server reads the
 * topic's tracked prompts itself and gives the model the newest of them,
 * to write other angles; and a prompt the brand already tracks, written
 * another way (case, punctuation, spacing, Turkish letters), is dropped.
 *
 * Setup's call to /prompts/from-topics names neither a count nor a brand,
 * and is as before: 5 prompts a topic, nothing read, nothing dropped.
 */

/** The prompts a topic the person may ask for. */
export const TOPIC_PROMPT_COUNTS = [5, 10, 25];

/** A topic's prompts when the call names no count: setup's 5. */
export const DEFAULT_TOPIC_PROMPT_COUNT = 5;

/**
 * The most prompts one call writes, topics × count: setup's largest call
 * (20 topics × 5). A larger count takes fewer topics a call, so a call
 * never costs more than one did before; the web asks for more topics in
 * more calls (web/src/lib/ai-brand-setup.ts).
 */
export const PROMPTS_PER_CALL = 100;

/** The brand's tracked prompts the model is shown at most, a call: the newest of each topic's. */
export const EXISTING_PROMPTS_CONTEXT = 200;

/** The brand's tracked prompts read at most, newest first, to drop a new one repeating one. */
export const EXISTING_PROMPTS_READ = 3000;

const READ_PAGE = 1000;

/**
 * The body of /prompts/from-topics: setup's, with an optional count (5, 10
 * or 25; anything else is refused), the brand whose topics they are, and
 * the funnel stage they are written for (suggestion-funnel-stage.js).
 */
export const topicPromptsBodySchema = promptsFromTopicsSchema
  .extend({
    count: z.literal(TOPIC_PROMPT_COUNTS).optional(),
    brandId: z.guid().optional(),
    stage: suggestionStageSchema.optional(),
  })
  .refine(
    (body) => body.topics.length * (body.count ?? DEFAULT_TOPIC_PROMPT_COUNT) <= PROMPTS_PER_CALL,
    {
      message: `At most ${PROMPTS_PER_CALL} prompts a call: fewer topics for a larger count.`,
      path: ['topics'],
    },
  );

/** One topic's prompts in the model's answer: `count` of them. */
function topicPrompt(count) {
  return z.object({
    topic: z.string(),
    prompts: z.array(z.string().min(30).max(100)).length(count),
  });
}

/**
 * The model's answer: `count` prompts for each topic. An online store's
 * (`store`) also says which of each topic's prompts are buying questions,
 * by their 0-based positions, so the Suggestions tab's discover card can
 * mark them "Buying" (topic suggestions mockup, 2026-12-11).
 */
export function topicPromptSchema(count = DEFAULT_TOPIC_PROMPT_COUNT, { store = false } = {}) {
  const one = topicPrompt(count);
  return z.object({
    topicPrompts: z.array(
      store
        ? one.extend({
            buying: z
              .array(
                z
                  .number()
                  .int()
                  .min(0)
                  .max(count - 1),
              )
              .max(count)
              .describe("0-based positions in this topic's prompts of the BUYING questions"),
          })
        : one,
    ),
  });
}

/** The buying positions the model gave, each once and within the topic's `count` prompts. */
export function buyingPositions(buying, count) {
  if (!Array.isArray(buying)) return [];
  return [...new Set(buying)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < count)
    .sort((a, b) => a - b);
}

/**
 * A prompt as two texts that ask the same thing share it: lower case, with
 * Turkish letters folded (İ, I and ı are all i; ç, ş, ğ, ö, ü lose their
 * marks), punctuation and spacing ignored. '' for no text.
 */
export function promptRepeatKey(text) {
  return String(text ?? '')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A topic's name as the brand's topics are matched with it: case and spacing aside. */
const topicKey = (name) =>
  String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/**
 * The prompts written, without those that repeat a tracked prompt or one
 * written before them in the same answer; `dropped` counts them. A store's
 * `buying` positions, and each prompt's funnel stage (`stages`), follow
 * their prompts to where they are kept.
 */
export function dropRepeats(topicPrompts, trackedTexts) {
  const seen = new Set(trackedTexts.map(promptRepeatKey).filter(Boolean));
  let dropped = 0;
  const groups = topicPrompts.map((group) => {
    const buying = Array.isArray(group.buying) ? new Set(group.buying) : null;
    const stages = Array.isArray(group.stages) ? group.stages : null;
    const prompts = [];
    const keptBuying = [];
    const keptStages = [];
    group.prompts.forEach((text, i) => {
      const key = promptRepeatKey(text);
      if (!key || seen.has(key)) {
        dropped += 1;
        return;
      }
      seen.add(key);
      if (buying?.has(i)) keptBuying.push(prompts.length);
      if (stages) keptStages.push(stages[i] ?? null);
      prompts.push(text);
    });
    return {
      ...group,
      prompts,
      ...(buying ? { buying: keptBuying } : {}),
      ...(stages ? { stages: keptStages } : {}),
    };
  });
  return { topicPrompts: groups, dropped };
}

/**
 * The brand's tracked prompts, for the topics asked: every text (paused
 * ones too, newest first, up to EXISTING_PROMPTS_READ), and each topic's
 * own newest, together at most EXISTING_PROMPTS_CONTEXT, shared evenly by
 * the topics. The brand's id came with the request, so each read is also
 * held to the caller's organization: a brand of another reads nothing.
 * `countByTopic` is how many each tracks among those read.
 * @returns {Promise<{ texts: string[], byTopic: Map<string, string[]>,
 *   countByTopic: Map<string, number> }>} both keyed by the topic's name as asked
 */
export async function readTrackedPrompts({ brandId, orgId, topics }) {
  const { data: topicRows, error: topicsError } = await supabaseAdmin
    .from('topics')
    .select('id, name, brands!inner(organization_id)')
    .eq('brand_id', brandId)
    .eq('brands.organization_id', orgId);
  if (topicsError) throw new Error(`topics: ${topicsError.message}`);
  const askedByKey = new Map(topics.map((name) => [topicKey(name), name]));
  const askedById = new Map();
  for (const row of topicRows ?? []) {
    const asked = askedByKey.get(topicKey(row.name));
    if (asked !== undefined) askedById.set(row.id, asked);
  }

  const rows = [];
  for (let from = 0; from < EXISTING_PROMPTS_READ; from += READ_PAGE) {
    const { data, error } = await supabaseAdmin
      .from('prompts')
      .select('text, topic_id, prompt_sets!inner(brand_id, brands!inner(organization_id))')
      .eq('prompt_sets.brand_id', brandId)
      .eq('prompt_sets.brands.organization_id', orgId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + READ_PAGE - 1);
    if (error) throw new Error(`prompts: ${error.message}`);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < READ_PAGE) break;
  }

  const perTopic = Math.floor(EXISTING_PROMPTS_CONTEXT / Math.max(1, topics.length));
  const byTopic = new Map();
  const countByTopic = new Map();
  const texts = [];
  for (const row of rows) {
    if (typeof row.text !== 'string') continue;
    texts.push(row.text);
    const asked = askedById.get(row.topic_id);
    if (asked === undefined) continue;
    countByTopic.set(asked, (countByTopic.get(asked) ?? 0) + 1);
    const list = byTopic.get(asked) ?? [];
    if (list.length < perTopic) list.push(row.text);
    byTopic.set(asked, list);
  }
  return { texts, byTopic, countByTopic };
}

/** The system prompt's line when the model is shown tracked prompts. */
export const NEW_ANGLES_RULE = `- Some topics already have tracked prompts, listed under them below. Write NEW prompts from angles they don't cover yet: comparisons and alternatives, the best options for a use or a budget, how-tos and problems, buying decisions. Never repeat or rephrase a listed prompt.`;

/** The user prompt's part listing each topic's tracked prompts; '' when there are none. */
export function trackedPromptsPart(byTopic) {
  const sections = [...byTopic.entries()]
    .filter(([, texts]) => texts.length > 0)
    .map(([topic, texts]) => `${topic}:\n${texts.map((text) => `- ${text}`).join('\n')}`);
  if (sections.length === 0) return '';
  return `\n\nPrompts these topics already track (write different ones):\n${sections.join('\n\n')}`;
}
