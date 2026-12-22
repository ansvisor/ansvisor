import { generateObject } from 'ai';
import { z } from 'zod';
import { logger } from './logger.js';

/**
 * The share of a prompt's Google volume estimated to get an AI answer: the
 * AI adoption rate. 45% by default, as AI Overviews now appear on roughly
 * 43–48% of Google searches (2026 estimates; it was about 15% a year
 * before, the old default). AI_VOLUME_MULTIPLIER overrides it.
 */
const parsedMultiplier = parseFloat(process.env.AI_VOLUME_MULTIPLIER);
export const AI_VOLUME_MULTIPLIER = Number.isFinite(parsedMultiplier) ? parsedMultiplier : 0.45;

export const intentKeywordSchema = z.object({
  intent: z
    .enum([
      'comparison',
      'how-to',
      'what-is',
      'best-top',
      'vs-review',
      'recommendation',
      'problem-solving',
      'other',
    ])
    .describe('The primary search intent behind this prompt'),
  promptKeywords: z
    .array(
      z
        .string()
        .describe(
          "A Google search made of the prompt's own words — 2 to 4 words, lowercase, every word taken from the prompt",
        ),
    )
    .min(2)
    .max(3)
    .describe("Two or three Google searches made of the prompt's own core words"),
  relatedKeywords: z
    .array(
      z
        .string()
        .describe(
          "A broader Google head term close to the prompt's topic — 1 to 3 words, lowercase, measurable Google Ads volume",
        ),
    )
    .min(2)
    .max(3)
    .describe('Two or three broader Google searches, close to the topic, that bring people to it'),
});

export const INTENT_SYSTEM_PROMPT = `You are a keyword research expert. Given an AI search prompt, you must:

1. Determine the primary search intent (comparison, how-to, what-is, best-top, vs-review, recommendation, or problem-solving).
2. Give 2 or 3 PROMPT keywords: Google searches made of the prompt's own words.
3. Give 2 or 3 RELATED keywords: broader Google searches close to the prompt's topic, that bring people to it.

Write every keyword in the prompt's language, in lowercase.

Prompt keywords:
- Every word must appear in the prompt. Another form of the same word is fine (plural, "managing" for "management"), and "open-source" may be written "open source".
- 2 to 4 words each: the prompt's core noun phrases as people type them into Google.
- Drop the modifiers that leave a search with no measurable volume: "best", "top", numbers, years, "for my website", "for developers". Long strings like "best portable motion control for travel 2026" return 0.
- No brand names unless the prompt is about that brand.

Related keywords:
- 1 to 3 words: broader head terms with measurable Google Ads volume.
- Close to the prompt's topic: someone searching the term could well ask this prompt. Not the whole industry: "search engine marketing" is too far for a prompt about open-source AEO tools.
- No brand names, no years, and none of the prompt keywords again.

Example A — prompt: "What are the best tools for managing remote teams?"
- Intent: best-top
- Prompt keywords: ["remote team management", "remote team tools", "managing remote teams"]
- Related keywords: ["remote work software", "team collaboration tools"]

Example B — prompt: "best portable motion control for travel 2026"
- Intent: best-top
- Prompt keywords: ["portable motion control", "motion control"]
- Related keywords: ["camera slider", "motion control camera", "video stabilizer"]

Notice: NO "best", NO "2026", NO "for travel" in the prompt keywords, and every one of their words is in the prompt.`;

/** Lowercase, accents and punctuation off, so words compare as people read them. */
function plainWords(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Scripts written without spaces between words: a word is found inside the text. */
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Two forms of one word: "platform" and "platforms", "hosting" and "hosted". */
function sameWord(a, b) {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  let common = 0;
  while (common < shorter && a[common] === b[common]) common += 1;
  return common >= 4 && common >= shorter - 3;
}

/**
 * Whether every word of `keyword` is in the prompt, as a word or another form
 * of it: the rule that keeps a prompt keyword the prompt's own (owner,
 * 2026-12-14: the Demand card showed keywords the prompt didn't have).
 */
export function usesPromptWords(promptText, keyword) {
  const prompt = plainWords(promptText);
  const words = prompt.split(' ').filter(Boolean);
  const tokens = plainWords(keyword).split(' ').filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every(
    (token) =>
      words.some((word) => sameWord(token, word)) ||
      (SPACELESS.test(token) && prompt.replace(/ /g, '').includes(token)),
  );
}

/**
 * The model's two lists, checked: a prompt keyword with a word the prompt
 * doesn't have moves to the related ones, and a keyword is listed once.
 * `keywords` is every keyword, the prompt's own first: the one list the
 * volume lookup and every older reader of prompt_volumes.keywords use.
 *
 * @returns {{ promptKeywords: string[], keywords: string[] }}
 */
export function splitPromptKeywords(promptText, promptKeywords, relatedKeywords) {
  const seen = new Set();
  const own = [];
  const related = [];
  const add = (list, keyword) => {
    const k = String(keyword).trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    list.push(k);
  };
  for (const keyword of promptKeywords ?? []) {
    add(usesPromptWords(promptText, keyword) ? own : related, keyword);
  }
  for (const keyword of relatedKeywords ?? []) add(related, keyword);
  return { promptKeywords: own, keywords: [...own, ...related] };
}

/**
 * Extract search intent and Google keywords from an AI search prompt: the
 * prompt's own (promptKeywords, which the Demand bars count) and the broader
 * ones that feed it, all in `keywords`. Single source of truth for the
 * volume analysis (analyzeBrandVolumes, which the setup run, the nightly
 * sweep and newly added prompts use), so the prompt/schema can never drift
 * apart.
 *
 * @param {string} promptText - The AI search prompt to analyze.
 * @param {import('ai').LanguageModel} aiModel - A resolved AI SDK model (from `resolveModel`).
 * @returns {Promise<{ intent: string, keywords: string[], promptKeywords: string[] }>}
 */
export async function extractIntentKeywords(promptText, aiModel) {
  const { object } = await generateObject({
    model: aiModel,
    schema: intentKeywordSchema,
    system: INTENT_SYSTEM_PROMPT,
    prompt: `Analyze this AI search prompt and give its intent, prompt keywords and related keywords:\n\n"${promptText}"`,
  });
  const { promptKeywords, keywords } = splitPromptKeywords(
    promptText,
    object.promptKeywords,
    object.relatedKeywords,
  );
  return { intent: object.intent, keywords, promptKeywords };
}

// Intent-only schema — reuses the EXACT enum from intentKeywordSchema so the
// Query Fan-out "intent" column can never drift from the Insights one.
export const intentOnlySchema = z.object({
  intent: intentKeywordSchema.shape.intent,
});

/**
 * What each intent label means: the chat model's list and a decision model's
 * criteria (#988), so the two classify by the same words.
 */
export const INTENT_CRITERIA = {
  comparison: 'weighing multiple options against each other',
  'how-to': 'accomplishing a task or process',
  'what-is': 'a definition or understanding a concept',
  'best-top': 'finding the best / top options in a category',
  'vs-review': 'a head-to-head or a review of a specific thing',
  recommendation: 'asking for a suggestion or what to pick',
  'problem-solving': 'fixing an issue or troubleshooting',
  other: 'none of the above fits',
};

export const INTENT_ONLY_SYSTEM_PROMPT = `You classify the primary search intent behind a short query into exactly one of these labels:

${Object.entries(INTENT_CRITERIA)
  .map(([label, meaning]) => `- ${label}: ${meaning}`)
  .join('\n')}

Return only the single best-fitting label.`;

/**
 * Classify the primary search intent of a query — intent only, no keyword
 * extraction and no volume work, so it's a cheaper call than
 * extractIntentKeywords. Shares the same intent enum (#333).
 *
 * @param {string} text - The sub-query / prompt to classify.
 * @param {import('ai').LanguageModel} aiModel - A resolved AI SDK model (from `resolveModel`).
 * @returns {Promise<string>} one of the intent enum values
 */
export async function classifyPromptIntent(text, aiModel) {
  const { object } = await generateObject({
    model: aiModel,
    schema: intentOnlySchema,
    system: INTENT_ONLY_SYSTEM_PROMPT,
    prompt: `Classify the search intent of this query:\n\n"${text}"`,
  });
  return object.intent;
}

/** The most questions a decision model answers in one request. */
export const DECIDER_BATCH_SIZE = 128;

/** Chat-model calls in flight at once, as the route has always made them. */
const CHAT_CONCURRENCY = 6;

/**
 * Classifies queries' intents with a decision model (#988): one `choice`
 * question per query, up to DECIDER_BATCH_SIZE per request, where the chat
 * model takes a call per query. A batch that fails, or an answer outside the
 * labels, leaves those queries out: nothing is guessed, so nothing wrong is
 * cached.
 *
 * @param {string[]} queries - normalized queries, each once
 * @param {(params: { state: object, questions: object }) => Promise<Record<string, object>>} decideFn - decider.js's decide
 * @returns {Promise<Record<string, string>>} the intent of each query answered
 */
export async function classifyIntentsByDecider(queries, decideFn) {
  const batches = [];
  for (let i = 0; i < queries.length; i += DECIDER_BATCH_SIZE) {
    batches.push(queries.slice(i, i + DECIDER_BATCH_SIZE));
  }
  const intents = {};
  const settled = await Promise.allSettled(
    batches.map(async (batch) => {
      const named = Object.fromEntries(batch.map((query, i) => [`q${i}`, query]));
      const answers = await decideFn({
        state: { task: 'Search intent of each query', queries: named },
        questions: Object.fromEntries(
          Object.entries(named).map(([name, query]) => [
            name,
            {
              type: 'choice',
              instructions: `The primary search intent behind query ${name}: "${query}".`,
              criteria: INTENT_CRITERIA,
            },
          ]),
        ),
      });
      for (const [name, query] of Object.entries(named)) {
        const choice = answers?.[name]?.choice;
        if (Object.hasOwn(INTENT_CRITERIA, choice)) intents[query] = choice;
      }
    }),
  );
  const failed = settled.filter((s) => s.status === 'rejected');
  if (failed.length > 0) {
    logger.warn(
      { err: failed[0].reason, batches: failed.length },
      '[fanout-intents] decision model batches failed; those queries stay unclassified',
    );
  }
  return intents;
}

/**
 * A fan-out sub-query as its intent is cached (fanout_query_intents, #333):
 * whitespace collapsed, trimmed, lower-cased, at most 512 characters; empty
 * when it isn't a string.
 *
 * @param {unknown} raw
 * @returns {string}
 */
export function normalizeIntentQuery(raw) {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 512) : '';
}

/**
 * Classifies the queries the cache doesn't hold yet. With
 * FANOUT_INTENTS_DECIDER set and a decision provider configured, a decision
 * model answers them in batches; otherwise the chat model takes each, six at a time,
 * as before. A query that fails stays out, and is asked again next time.
 *
 * @param {string[]} queries - normalized queries, each once
 * @param {object} deps
 * @param {() => import('ai').LanguageModel} deps.chatModel - resolves the chat model, only when it's used
 * @param {(params: object) => Promise<Record<string, object>>} deps.decideFn
 * @param {() => boolean} deps.deciderConfigured
 * @returns {Promise<Record<string, string>>} the intent of each query classified
 */
export async function classifyQueryIntents(queries, { chatModel, decideFn, deciderConfigured }) {
  if (queries.length === 0) return {};
  if (process.env.FANOUT_INTENTS_DECIDER && deciderConfigured()) {
    return classifyIntentsByDecider(queries, decideFn);
  }
  const aiModel = chatModel();
  const intents = {};
  for (let i = 0; i < queries.length; i += CHAT_CONCURRENCY) {
    const chunk = queries.slice(i, i + CHAT_CONCURRENCY);
    const settled = await Promise.allSettled(
      chunk.map((query) => classifyPromptIntent(query, aiModel)),
    );
    settled.forEach((s, j) => {
      if (s.status === 'fulfilled') intents[chunk[j]] = s.value;
    });
  }
  return intents;
}
