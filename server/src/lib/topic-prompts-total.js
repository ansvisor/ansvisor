import { generateObject } from 'ai';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { resolveModel } from './ai-provider.js';
import { businessQuestionsRule, ruleStages } from './business-questions.js';
import { promptYearRule, withoutYear } from './current-year.js';
import { getLanguageName } from './languages.js';
import { logger } from './logger.js';
import { promptRulesSection, readPromptRules } from './prompt-rules.js';
import { SUGGESTION_COUNTS, suggestionCountMax } from './prompt-suggestion-refresh.js';
import { withRetry } from './retry.js';
import { buyingPromptsRule } from './setup-buying-questions.js';
import {
  FUNNEL_STAGES,
  STAGE_NEW_ANGLES_RULE,
  stagePartLine,
  suggestionStageSchema,
  topicPromptStages,
  topicStageRule,
} from './suggestion-funnel-stage.js';
import {
  dropRepeats,
  readTrackedPrompts,
  topicPromptSchema,
  trackedPromptsPart,
} from './topic-prompts-scale.js';

/**
 * "By topic" on Prompt Suggestions, asked as one total (owner, 2026-12-28):
 * 25, 50, 100 or 250 prompts, as Find New Prompts, shared among the topics
 * picked. The server shares them out and makes the model calls, so the
 * plan's most holds whatever the web sends.
 */

/** A trial's most a time (owner, 2026-12-28). */
export const TRIAL_TOPIC_TOTAL = 50;
/** One topic's prompts a call: a longer list repeats itself, so it is written in parts. */
export const PROMPTS_PER_TOPIC_CALL = 25;
/** All the prompts a call writes at most, so an answer comes in well under a minute. */
export const PROMPTS_PER_TOTAL_CALL = 50;
/** Topics one ask may name. */
export const MAX_TOTAL_TOPICS = 500;
/** Model calls one ask runs at once. */
const CALLS_AT_ONCE = 5;

/** The most prompts one ask may be for on this plan. */
export function topicTotalMax(plan) {
  if (plan?.trial === true || plan?.noCardTrial === true) return TRIAL_TOPIC_TOTAL;
  return suggestionCountMax(plan);
}

export const topicTotalBodySchema = z.object({
  topicIds: z.array(z.guid()).min(1).max(MAX_TOTAL_TOPICS),
  total: z.literal(SUGGESTION_COUNTS),
  stage: suggestionStageSchema.default('balanced'),
});

/**
 * How many prompts each topic gets: the total shared evenly, the rest one
 * each to the first ones given (those that track the fewest). With more
 * topics than prompts, the last ones get none.
 */
export function shareTotal(topics, total) {
  const base = Math.floor(total / topics.length);
  const rest = total - base * topics.length;
  return topics
    .map((topic, i) => ({ topic, count: base + (i < rest ? 1 : 0) }))
    .filter((share) => share.count > 0);
}

/**
 * The calls that write a total: topics asked for the same number, stages
 * and part go together, up to PROMPTS_PER_TOTAL_CALL. A "balanced" topic
 * whose number doesn't divide by three gives its odd ones to the stages in
 * turn, so the whole list stays balanced where each topic gets one or two.
 */
export function planCalls(shares, stage) {
  const groups = new Map();
  let turn = 0;
  for (const { topic, count } of shares) {
    const parts = Math.ceil(count / PROMPTS_PER_TOPIC_CALL);
    for (let part = 0; part < parts; part += 1) {
      const n = Math.floor(count / parts) + (part < count % parts ? 1 : 0);
      let split;
      if (stage === 'balanced') {
        split = Object.fromEntries(FUNNEL_STAGES.map((s) => [s, Math.floor(n / 3)]));
        for (let i = 0; i < n % 3; i += 1) {
          split[FUNNEL_STAGES[turn % 3]] += 1;
          turn += 1;
        }
      }
      const key = JSON.stringify([n, split, part, parts]);
      const group = groups.get(key) ?? { count: n, split, part, parts, topics: [] };
      group.topics.push(topic);
      groups.set(key, group);
    }
  }
  return [...groups.values()].flatMap((group) => {
    const perCall = Math.max(1, Math.floor(PROMPTS_PER_TOTAL_CALL / group.count));
    const calls = [];
    for (let i = 0; i < group.topics.length; i += perCall) {
      calls.push({ ...group, topics: group.topics.slice(i, i + perCall) });
    }
    return calls;
  });
}

/** A store's buying questions: its share where a topic gets enough, else in general. */
function buyingRule({ store, stage, count, brandName, langName }) {
  if (!store || stage === 'learn') return '';
  if (count < 5 && stage !== 'choose') {
    return `\n- This brand is an online store: where a prompt compares or chooses, make it a question a shopper asks right before buying (the best brands, a budget, where to buy, which model). Generic, never the name "${brandName}".`;
  }
  return `\n${buyingPromptsRule({ brandName, langName, perTopic: count, fifths: stage === 'choose' ? 4 : 2 })}`;
}

/** The instructions of one call (planCalls). */
export function totalCallSystem({ brand, langName, stage, call, tracked, rules }) {
  const store = brand.site_type === 'ecommerce';
  const fit = store ? '' : businessQuestionsRule({ stages: ruleStages(stage) });
  return `You are an AEO (Answer Engine Optimization) expert. Generate exactly ${call.count} search prompts per topic that real users would type into AI search engines.

RULES:
- Keep prompts SHORT and concise — between 30 and 100 characters. Aim for 40-80 characters.
- Write them like real quick searches, e.g. "best CRM software for growing small businesses" or "top email marketing tools for startups".
${promptYearRule()}
- Do NOT use the brand name "${brand.name}" in the prompts.
- Each prompt should be relevant to the specific topic it belongs to.
- Focus on queries where the brand could organically appear in AI-generated answers.
${topicStageRule(stage, call.count, call.split)}${call.parts > 1 ? `\n${stagePartLine(stage, call.part, call.parts)}` : ''}${fit ? `\n${fit}` : ''}${tracked ? `\n${STAGE_NEW_ANGLES_RULE}` : ''}${buyingRule({ store, stage, count: call.count, brandName: brand.name, langName })}
IMPORTANT: All prompts MUST be written in ${langName}.${promptRulesSection(rules)}`;
}

async function writeCall({ call, brand, stage, trackedByTopic, rules }) {
  const langName = getLanguageName(brand.language);
  const names = call.topics.map((topic) => topic.name);
  const tracked = trackedPromptsPart(
    new Map(names.filter((n) => trackedByTopic.has(n)).map((n) => [n, trackedByTopic.get(n)])),
  );
  const { object } = await withRetry(
    () =>
      generateObject({
        model: resolveModel(process.env.PROMPT_SUGGESTION_MODEL || 'google/gemini-3-flash-preview'),
        schema: topicPromptSchema(call.count),
        system: totalCallSystem({ brand, langName, stage, call, tracked, rules }),
        prompt: `Brand: ${brand.name}
Industry: ${brand.industry || 'Not specified'}
Description: ${brand.description || 'Not specified'}
Language: ${langName} — write ALL prompts in this language.

Generate ${call.count} search prompts for each of these topics:
${names.map((name, i) => `${i + 1}. ${name}`).join('\n')}${tracked}

Return the exact topic names as provided above, in the same order.`,
      }),
    { attempts: 3, baseDelayMs: 500, label: 'prompts-by-topic' },
  );
  const nameKey = (name) => String(name).trim().toLowerCase().replace(/\s+/g, ' ');
  const byName = new Map(object.topicPrompts.map((group) => [nameKey(group.topic), group]));
  const inOrder = object.topicPrompts.length === call.topics.length;
  return call.topics.map((topic, i) => {
    // By its name, else by its place when every topic came back.
    const group = byName.get(nameKey(topic.name)) ?? (inOrder ? object.topicPrompts[i] : null);
    const prompts = (group?.prompts ?? []).slice(0, call.count).map(withoutYear);
    return {
      topicId: topic.id,
      prompts,
      stages: topicPromptStages(stage, call.count, call.split).slice(0, prompts.length),
    };
  });
}

/** Runs `work` over `items`, CALLS_AT_ONCE at a time; each settles on its own. */
async function settleSome(items, work) {
  const results = new Array(items.length);
  let next = 0;
  const runner = async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      try {
        results[i] = { value: await work(items[i]) };
      } catch (error) {
        results[i] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CALLS_AT_ONCE, items.length) }, runner));
  return results;
}

/**
 * Writes `total` prompts for the brand's topics named, none repeating one
 * the brand tracks or another in the list. Topics that aren't the brand's
 * are left out. A call that fails leaves its prompts out; it throws only
 * when every one does. The caller has checked the person, the brand and the
 * plan's most (topicTotalMax).
 * @returns {Promise<Array<{ topicId: string, topic: string, prompts: string[],
 *   stages: string[] }>>} in the order asked; [] when no topic is the brand's
 */
export async function writeTopicTotal({ brand, orgId, topicIds, total, stage, log = logger }) {
  const { data, error } = await supabaseAdmin
    .from('topics')
    .select('id, name')
    .eq('brand_id', brand.id);
  if (error) throw new Error(`topics: ${error.message}`);
  const byId = new Map((data ?? []).map((topic) => [topic.id, topic]));
  const asked = [...new Set(topicIds)].map((id) => byId.get(id)).filter(Boolean);
  if (asked.length === 0) return [];

  const tracked = await readTrackedPrompts({
    brandId: brand.id,
    orgId,
    topics: asked.map((topic) => topic.name),
  });
  const size = (topic) => tracked.countByTopic.get(topic.name) ?? 0;
  const calls = planCalls(
    shareTotal(
      [...asked].sort((a, b) => size(a) - size(b)),
      total,
    ),
    stage,
  );
  const rules = await readPromptRules(brand.id);
  const results = await settleSome(calls, (call) =>
    writeCall({ call, brand, stage, trackedByTopic: tracked.byTopic, rules }),
  );
  const failed = results.filter((result) => result.error);
  if (failed.length === results.length) throw failed[0].error;
  if (failed.length > 0) {
    log.warn({ err: failed[0].error, failed: failed.length }, 'prompts-by-topic: calls failed');
  }

  const groups = asked.map((topic) => {
    const own = results
      .flatMap((result) => result.value ?? [])
      .filter((group) => group.topicId === topic.id);
    return {
      topicId: topic.id,
      topic: topic.name,
      prompts: own.flatMap((group) => group.prompts),
      stages: own.flatMap((group) => group.stages),
    };
  });
  return dropRepeats(groups, tracked.texts).topicPrompts.filter((g) => g.prompts.length > 0);
}
