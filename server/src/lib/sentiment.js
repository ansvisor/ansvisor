/**
 * Provider-agnostic brand sentiment analysis.
 *
 * Replaces the OpenAI-only implementation in openai-tracker.js, which called
 * `openai.responses.create()` directly and therefore made OPENAI_API_KEY
 * mandatory for every self-hosted install — even one tracking Claude only, or
 * reading every engine through Cloro. Sentiment runs on both paths (the API
 * tracking worker and the Cloro result handler), so that single hard-coded
 * client was the last thing forcing an OpenAI account.
 *
 * Routing now goes through resolveModel(), so SENTIMENT_MODEL accepts any
 * configured provider: "anthropic/claude-haiku-4-5", "google/gemini-3-flash",
 * "openrouter/…". Unset, it is Claude Haiku on a server with an Anthropic key
 * (SENTIMENT_CLAUDE), else DEFAULT_SENTIMENT_MODEL; a model that fails falls
 * back to the next of those (sentimentChatModels).
 *
 * With a decision provider configured (DECIDER_PROVIDER, decider.js) and no
 * SENTIMENT_MODEL, a decision model answers instead (#987): sentiment is a
 * three-way choice, which
 * it answers with real probabilities, far cheaper, and with room for the whole
 * answer. A chat model reads at most a 3,000-character excerpt, and the
 * excerpt is built around the brand's mentions (#986): the first 3,000
 * characters missed every brand named later, and those all came back neutral.
 */

import { generateObject } from 'ai';
import { z } from 'zod';
import { getAvailableProviders, resolveModel } from './ai-provider.js';
import { decide, deciderProvider, isDeciderConfigured } from './decider.js';
import { brandMentionRanges, competitorMentionRanges } from './response-parser.js';
import { ownBrandNames } from './brand-aliases.js';
import { logger } from './logger.js';
import { generationCostUsd } from './improve-cost.js';
import { modelsToTry } from './local-model.js';
import { noteSentimentUsage } from './sentiment-failures.js';
import { objectOptions } from './structured-output.js';

/**
 * The chat model when SENTIMENT_MODEL is unset, and the one a failing
 * SENTIMENT_MODEL falls back to: Gemini 3 Flash, which the prompt suggestions
 * already run on. It was openai/gpt-5-mini until OpenAI retired that model
 * (404 "The model `gpt-5-mini` has been deprecated"): from 12 Dec 2026 every
 * analysis failed and every answer naming a brand was saved neutral.
 */
export const DEFAULT_SENTIMENT_MODEL = 'google/gemini-3-flash-preview';

/**
 * The chat model when SENTIMENT_MODEL is unset on a server with an Anthropic
 * key: Claude Haiku 5.5, the Content Editor's reading model (content-brief.js),
 * which gives the same three-way verdict for far less per analysis than
 * Gemini 3 Flash. A server without the key runs DEFAULT_SENTIMENT_MODEL.
 */
export const SENTIMENT_CLAUDE = 'anthropic/claude-haiku-5-5';

/**
 * The most a Claude analysis may answer with (structured-output.js): Claude
 * 5.5 thinks by default and its thinking counts toward it; the verdict itself
 * is a few dozen tokens.
 */
const CLAUDE_MAX_TOKENS = 8_000;

/** Providers whose models OpenRouter serves under the same names. */
const SAME_NAMES_ON_OPENROUTER = ['openai', 'google'];

/** Longest excerpt sent to a chat model — the original limit. */
const MAX_RESPONSE_CHARS = 3000;

/** Longest excerpt sent to the decision model, well inside its context. */
const MAX_DECIDER_CHARS = 100_000;

/** Characters kept on each side of a brand mention in an excerpt. */
const MENTION_CONTEXT_CHARS = 600;

/** The opening often frames the whole answer, so excerpts keep it. */
const OPENING_CHARS = 400;

// `confidence` carries no min/max: Anthropic rejects `minimum`/`maximum` on
// numeric properties in strict structured-output mode ("For 'number' type,
// properties maximum, minimum are not supported"), and OpenRouter surfaces that
// 400 from every backing provider — Anthropic, Azure and Bedrock alike. The
// range is enforced in code below instead, as the original implementation did.
export const sentimentSchema = z.object({
  sentiment: z.enum(['positive', 'neutral', 'negative']),
  confidence: z.number(),
  reason: z.string(),
});

/** What each answer means, for the decision model. */
const SENTIMENT_CRITERIA = {
  positive:
    'The response recommends the brand, lists or ranks it among the suggested or best options, or describes it favourably.',
  neutral:
    'The response mentions the brand only as a source, a citation or in passing, without recommending or criticising it.',
  negative:
    'The response criticises the brand, warns against it, or ranks it poorly compared with the alternatives.',
};

/** Clamp to [0,1] — the schema cannot express it portably. */
function clampConfidence(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/**
 * The chat models' instructions, with the decision model's meaning of each
 * answer (SENTIMENT_CRITERIA), so every model draws the line between positive
 * and neutral in the same place. Without them it moved with the model: after
 * the move to Claude Haiku (Dec 2026) one brand's positive share fell from
 * about 90% to 50% overnight, its answers that list the brand among the best
 * options turned neutral, and no negatives were added.
 */
export const SENTIMENT_SYSTEM_PROMPT = [
  'You are a brand sentiment analyzer. Given an AI-generated response and a brand name, decide how the response treats that brand.',
  "Judge only how it treats this brand, not other brands or the response's overall tone. Answer with exactly one of:",
  ...Object.entries(SENTIMENT_CRITERIA).map(([choice, meaning]) => `- ${choice}: ${meaning}`),
].join('\n');

/**
 * The parts of `text` that talk about the brand, within `budget` characters:
 * the opening, then the text around each mention, with overlapping stretches
 * merged. Text that fits is returned whole; text that never names the brand
 * is cut to its first `budget` characters.
 *
 * @param {string} text
 * @param {{ brandName: string, domains?: string[], aliases?: string[] }} brand
 * @param {number} budget
 */
export function brandExcerpt(text, brand, budget) {
  if (text.length <= budget) return text;
  return excerptAround(text, brandMentionRanges(text, brand), budget);
}

/**
 * The opening of `text`, then the text around each of `ranges` ([start, end),
 * in order), overlaps merged, within `budget` characters; its first `budget`
 * characters when there are no ranges.
 */
function excerptAround(text, ranges, budget) {
  if (text.length <= budget) return text;
  if (ranges.length === 0) return text.slice(0, budget);

  const merged = [];
  for (const [start, end] of [
    [0, OPENING_CHARS],
    ...ranges.map(([s, e]) => [
      Math.max(0, s - MENTION_CONTEXT_CHARS),
      Math.min(text.length, e + MENTION_CONTEXT_CHARS),
    ]),
  ]) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }

  const separator = '\n…\n';
  let excerpt = '';
  for (const [start, end] of merged) {
    const gap = excerpt ? separator : '';
    const room = budget - excerpt.length - gap.length;
    if (room <= 0) break;
    excerpt += gap + text.slice(start, Math.min(end, start + room));
  }
  return excerpt;
}

/**
 * The brand as the models are told it: its name, and the other names an
 * answer may call it by (00575), so a mention by one of those is read as the
 * brand's.
 */
function brandLabel(brand) {
  const others = ownBrandNames(brand).slice(1);
  const name = `"${brand.brandName}"`;
  return others.length ? `${name} (also called ${others.map((n) => `"${n}"`).join(', ')})` : name;
}

async function sentimentByDecider(responseText, brand) {
  const answers = await decide({
    state: {
      brand: brand.brandName,
      ai_response: brandExcerpt(responseText, brand, MAX_DECIDER_CHARS),
    },
    questions: {
      sentiment: {
        type: 'choice',
        instructions: `How does the AI response treat the brand ${brandLabel(brand)}? Judge only how it treats this brand, not other brands or the response's overall tone.`,
        criteria: SENTIMENT_CRITERIA,
      },
    },
  });

  const { choice, probabilities } = answers.sentiment ?? {};
  if (!Object.hasOwn(SENTIMENT_CRITERIA, choice)) {
    throw new Error(`Unexpected sentiment answer: ${JSON.stringify(answers.sentiment)}`);
  }
  return { sentiment: choice, confidence: clampConfidence(probabilities?.[choice]), reason: '' };
}

/**
 * `model` ("provider/model") as this server can call it: an OpenAI or Google
 * model on a server without that provider's key but with an OpenRouter one
 * goes through OpenRouter, which serves it under the same name. Anything
 * else is left as it is, and resolveModel says when its provider isn't
 * configured.
 */
function reachable(model, available) {
  const [provider] = model.split('/');
  if (
    SAME_NAMES_ON_OPENROUTER.includes(provider) &&
    !available.includes(provider) &&
    available.includes('openrouter')
  ) {
    return `openrouter/${model}`;
  }
  return model;
}

/** The model an analysis runs without SENTIMENT_MODEL: Claude Haiku with an Anthropic key. */
function unpinnedModel(available) {
  return available.includes('anthropic')
    ? SENTIMENT_CLAUDE
    : reachable(DEFAULT_SENTIMENT_MODEL, available);
}

/**
 * The chat model, as "provider/model": SENTIMENT_MODEL, else Claude Haiku on a
 * server with an Anthropic key, else the default, as this server can reach it
 * (reachable): a server keeping its analysis keys on OpenRouter failed every
 * answer here once the decision model failed too.
 */
export function sentimentChatModel(available = getAvailableProviders()) {
  return process.env.SENTIMENT_MODEL
    ? reachable(process.env.SENTIMENT_MODEL, available)
    : unpinnedModel(available);
}

/**
 * The chat models an analysis tries, in turn: sentimentChatModel, then Claude
 * Haiku (with an Anthropic key), then DEFAULT_SENTIMENT_MODEL. A
 * SENTIMENT_MODEL pinned to a model its provider has since retired (as
 * openai/gpt-5-mini was in Dec 2026) no longer fails every answer while
 * someone finds the setting, and a Claude outage falls back to Gemini. With a
 * local model, modelsToTry (local-model.js) says which of these it answers.
 */
export function sentimentChatModels(available = getAvailableProviders()) {
  return modelsToTry([
    sentimentChatModel(available),
    unpinnedModel(available),
    reachable(DEFAULT_SENTIMENT_MODEL, available),
  ]);
}

/** Longest message kept from a model's failure. */
const REASON_CHARS = 200;

/**
 * What went wrong, for the staff and the logs: the error's first line,
 * shortened, with anything that looks like a key or a token taken out.
 */
export function failureReason(err) {
  const line = String(err?.message ?? err ?? 'Unknown error').split('\n')[0];
  const clean = line
    .replace(/\b(?:sk|pk|rk)-[\w*.-]{4,}/gi, '[key]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [key]')
    .replace(/\b[\w-]{32,}\b/g, '[key]')
    .trim();
  return clean.length > REASON_CHARS ? `${clean.slice(0, REASON_CHARS - 1)}…` : clean;
}

/** The HTTP status a provider answered with, when the error carries one. */
function statusOf(err) {
  for (const value of [err?.statusCode, err?.status, err?.cause?.statusCode, err?.cause?.status]) {
    if (Number.isInteger(value) && value >= 100 && value < 600) return value;
  }
  return null;
}

/**
 * One model's failure: which step ('decider', the decision model, or
 * 'chat', the chat model), its provider and model, the HTTP status when
 * there is one, and failureReason's message. Never a key or a header.
 */
function failureStep(step, providerModel, err) {
  const [provider, ...rest] = providerModel.split('/');
  return {
    step,
    provider,
    model: rest.length ? rest.join('/') : null,
    status: statusOf(err),
    message: failureReason(err),
  };
}

/** A failed step as one line: "chat model (openai/gpt-5-mini): 401 Incorrect API key …". */
export function describeFailureStep({ step, provider, model, status, message }) {
  const name = step === 'decider' ? 'decision model' : 'chat model';
  const said = status && !message.includes(String(status)) ? `${status} ${message}` : message;
  return `${name} (${model ? `${provider}/${model}` : provider}): ${said}`;
}

/**
 * The provider options of an analysis on `modelName`: a Gemini model called
 * through Google thinks at the "low" level. A three-way verdict needs little
 * reasoning, and Gemini 3 otherwise thinks at its highest level, its thoughts
 * billed as output: about two and a half times the cost of each analysis.
 * Nothing for any other model.
 */
export function sentimentProviderOptions(modelName) {
  return modelName.startsWith('google/')
    ? { google: { thinkingConfig: { thinkingLevel: 'low' } } }
    : undefined;
}

/**
 * One analysis's tokens and estimated cost, from the usage its model
 * reported: input and output tokens (a Gemini or Claude model's thinking is
 * in its output) and their USD at list price (improve-cost.js). For the
 * staff's Sentiment page (sentiment-failures.js, sentiment-repair-job.js).
 */
export function sentimentUsage(modelName, usage) {
  const inputTokens = Number(usage?.inputTokens) || 0;
  const outputTokens = Number(usage?.outputTokens) || 0;
  return {
    model: modelName,
    inputTokens,
    outputTokens,
    costUsd: generationCostUsd(modelName, { inputTokens, outputTokens }),
  };
}

async function sentimentByChatModel(responseText, brand, modelName, onUsage) {
  const model = resolveModel(modelName);
  const providerOptions = sentimentProviderOptions(modelName);

  // Claude takes the schema as its structured output and a token limit; any
  // other model gets the schema as it is (structured-output.js).
  const { object, usage } = await generateObject({
    model,
    ...objectOptions(modelName, sentimentSchema, { maxOutputTokens: CLAUDE_MAX_TOKENS }),
    system: SENTIMENT_SYSTEM_PROMPT,
    prompt: `Brand: ${brandLabel(brand)}\n\nAI Response:\n${brandExcerpt(responseText, brand, MAX_RESPONSE_CHARS)}`,
    ...(providerOptions ? { providerOptions } : {}),
  });

  onUsage?.(sentimentUsage(modelName, usage));
  return { ...object, confidence: clampConfidence(object.confidence) };
}

/**
 * Analyze sentiment of an AI response toward a specific brand, and throw when
 * it can't: the decision model falls back to the chat models
 * (sentimentChatModels), each in turn, and when they all fail the error
 * thrown says which model failed and why, e.g.
 * "decision model (openrouter): 402 …; chat model (openai/gpt-5-mini): 404 …;
 * chat model (google/gemini-3-flash-preview): Provider "google" is not
 * configured …", with each step in `steps` (failureStep). For a caller that must tell a
 * failed analysis from a neutral answer (sentiment-repair.js); tracking uses
 * analyzeSentimentAI below. Same arguments and result.
 *
 * @param {string} responseText - The AI-generated response text
 * @param {string} brandName - The brand name to analyze sentiment for
 * @param {string[]} [domains] - The brand's domains, which also count as mentions
 * @param {string[]} [aliases] - The brand's other names (00575), which also count as mentions
 * @param {{ onUsage?: (usage: ReturnType<typeof sentimentUsage>) => void }} [options] - `onUsage`
 *   hears each chat model's answer's tokens and cost (sentimentUsage)
 * @returns {Promise<{ sentiment: 'positive'|'neutral'|'negative', confidence: number, reason: string }>}
 */
export async function analyzeSentimentStrict(
  responseText,
  brandName,
  domains = [],
  aliases = [],
  { onUsage } = {},
) {
  const brand = { brandName, domains, aliases };

  const steps = [];
  // An explicit SENTIMENT_MODEL is a choice of chat model, and wins.
  if (!process.env.SENTIMENT_MODEL && isDeciderConfigured()) {
    try {
      return await sentimentByDecider(responseText, brand);
    } catch (err) {
      logger.warn({ err }, '[sentiment-ai] decision model failed, falling back to the chat model');
      steps.push(failureStep('decider', deciderProvider(), err));
    }
  }

  const chatModels = sentimentChatModels();
  let lastError;
  for (const [i, chatModel] of chatModels.entries()) {
    try {
      return await sentimentByChatModel(responseText, brand, chatModel, onUsage);
    } catch (err) {
      lastError = err;
      steps.push(failureStep('chat', chatModel, err));
      if (i < chatModels.length - 1) {
        logger.warn(
          { err, model: chatModel },
          '[sentiment-ai] chat model failed, falling back to the default',
        );
      }
    }
  }
  const failure = new Error(steps.map(describeFailureStep).join('; '), { cause: lastError });
  failure.steps = steps;
  throw failure;
}

/**
 * Analyze sentiment of an AI response toward a specific brand.
 *
 * Never throws: a failure here must not lose an otherwise valid tracking
 * result. The decision model falls back to the chat model, and the chat model
 * to neutral, exactly as the previous implementation did. A neutral that
 * stands for a failure says so (`failed: true`, with `error`, the reason, and
 * `steps`, each model's failure), so the caller can count it
 * (sentiment-failures.js): from 12 Dec 2026 every
 * analysis failed for days, and the answers, saved neutral, looked like real
 * neutrals.
 *
 * @param {string} responseText - The AI-generated response text
 * @param {string} brandName - The brand name to analyze sentiment for
 * @param {string[]} [domains] - The brand's domains, which also count as mentions
 * @param {string[]} [aliases] - The brand's other names (00575), which also count as mentions
 * @returns {Promise<{ sentiment: 'positive'|'neutral'|'negative', confidence: number, reason: string, failed?: true, error?: string, steps?: object[] }>}
 */
export async function analyzeSentimentAI(responseText, brandName, domains = [], aliases = []) {
  try {
    // Each answer's tokens and cost go to the server's tally (sentiment-failures.js).
    return await analyzeSentimentStrict(responseText, brandName, domains, aliases, {
      onUsage: (usage) => noteSentimentUsage(usage),
    });
  } catch (err) {
    logger.error({ err }, '[sentiment-ai] failed, falling back to neutral');
    return {
      sentiment: 'neutral',
      confidence: 0,
      reason: 'Analysis failed',
      failed: true,
      error: err?.steps ? err.message : failureReason(err),
      steps: err?.steps ?? [],
    };
  }
}

// ── One analysis for every brand an answer names ────────────────────────────

/**
 * Longest excerpt a chat model reads when the answer names competitors too:
 * the text around every named brand, so wider than MAX_RESPONSE_CHARS.
 */
const MAX_ANSWER_CHARS = 6000;

/** Most competitors one analysis reads; an answer rarely names more. */
export const MAX_RIVALS_PER_ANALYSIS = 15;

/**
 * The chat models' answer when the answer names competitors: one verdict per
 * brand, by the key the prompt gives it ("brand" for ours, "r1", "r2"… for
 * the competitors). Same note on `confidence` as sentimentSchema.
 */
export const answerSentimentSchema = z.object({
  brands: z.array(
    z.object({
      key: z.string(),
      sentiment: z.enum(['positive', 'neutral', 'negative']),
      confidence: z.number(),
      reason: z.string(),
    }),
  ),
});

/** The chat models' instructions for answerSentimentSchema, with the same criteria. */
export const ANSWER_SENTIMENT_SYSTEM_PROMPT = [
  'You are a brand sentiment analyzer. Given an AI-generated response and the brands it names, each with a key, decide how the response treats each brand.',
  "Judge each brand on its own: only how the response treats that brand, not the other brands or the response's overall tone. For every brand listed, answer with its key and exactly one of:",
  ...Object.entries(SENTIMENT_CRITERIA).map(([choice, meaning]) => `- ${choice}: ${meaning}`),
  'Give each a short reason in English, one sentence of at most 25 words.',
].join('\n');

/** The keys the brands go by in one analysis: "brand" for ours, "r1"… for competitors. */
function rivalKey(i) {
  return `r${i + 1}`;
}

/** A competitor as the models are told it: its name, and its merged names (00543). */
function rivalLabel(comp) {
  const others = (comp.aliases || []).filter(Boolean);
  const name = `"${comp.name}"`;
  return others.length ? `${name} (also called ${others.map((n) => `"${n}"`).join(', ')})` : name;
}

/** The answer's text around our brand (when read) and every competitor read. */
function answerExcerpt(text, brand, analyseBrand, rivals, budget) {
  if (text.length <= budget) return text;
  const ranges = [
    ...(analyseBrand ? brandMentionRanges(text, brand, rivals) : []),
    ...rivals.flatMap((comp) => competitorMentionRanges(text, comp)),
  ].sort((a, b) => a[0] - b[0]);
  return excerptAround(text, ranges, budget);
}

/**
 * The analysis's verdicts as answerSentimentStrict gives them: ours (when
 * asked) and each competitor's by its id. A competitor the model left out is
 * missing (not analysed); our brand missing when asked is a failure.
 */
function verdicts(byKey, analyseBrand, rivals) {
  const brand = analyseBrand ? byKey.get('brand') : null;
  if (analyseBrand && !brand) throw new Error('The analysis gave no verdict for the brand');
  const read = new Map();
  rivals.forEach((comp, i) => {
    const verdict = byKey.get(rivalKey(i));
    if (verdict) read.set(comp.id, verdict);
  });
  return { brand: brand ?? null, rivals: read };
}

async function answerSentimentByDecider(responseText, brand, analyseBrand, rivals) {
  const question = (label) => ({
    type: 'choice',
    instructions: `How does the AI response treat the brand ${label}? Judge only how it treats this brand, not other brands or the response's overall tone.`,
    criteria: SENTIMENT_CRITERIA,
  });
  const questions = {};
  if (analyseBrand) questions.sentiment = question(brandLabel(brand));
  rivals.forEach((comp, i) => {
    questions[`rival_${rivalKey(i)}`] = question(rivalLabel(comp));
  });
  const answers = await decide({
    state: {
      brand: analyseBrand ? brand.brandName : undefined,
      competitors: rivals.map((comp) => comp.name),
      ai_response: answerExcerpt(responseText, brand, analyseBrand, rivals, MAX_DECIDER_CHARS),
    },
    questions,
  });

  const byKey = new Map();
  const take = (key, answer) => {
    const { choice, probabilities } = answer ?? {};
    if (!Object.hasOwn(SENTIMENT_CRITERIA, choice)) return;
    byKey.set(key, {
      sentiment: choice,
      confidence: clampConfidence(probabilities?.[choice]),
      reason: '',
    });
  };
  if (analyseBrand) take('brand', answers.sentiment);
  rivals.forEach((_, i) => take(rivalKey(i), answers[`rival_${rivalKey(i)}`]));
  return verdicts(byKey, analyseBrand, rivals);
}

async function answerSentimentByChatModel(
  responseText,
  brand,
  analyseBrand,
  rivals,
  modelName,
  onUsage,
) {
  const model = resolveModel(modelName);
  const providerOptions = sentimentProviderOptions(modelName);
  const listed = [
    ...(analyseBrand ? [`- brand: ${brandLabel(brand)}`] : []),
    ...rivals.map((comp, i) => `- ${rivalKey(i)}: ${rivalLabel(comp)}`),
  ].join('\n');

  const { object, usage } = await generateObject({
    model,
    ...objectOptions(modelName, answerSentimentSchema, { maxOutputTokens: CLAUDE_MAX_TOKENS }),
    system: ANSWER_SENTIMENT_SYSTEM_PROMPT,
    prompt: `Brands:\n${listed}\n\nAI Response:\n${answerExcerpt(responseText, brand, analyseBrand, rivals, MAX_ANSWER_CHARS)}`,
    ...(providerOptions ? { providerOptions } : {}),
  });

  onUsage?.(sentimentUsage(modelName, usage));
  const byKey = new Map();
  for (const item of object?.brands ?? []) {
    if (!item || byKey.has(item.key)) continue;
    byKey.set(item.key, {
      sentiment: item.sentiment,
      confidence: clampConfidence(item.confidence),
      reason: typeof item.reason === 'string' ? item.reason.trim() : '',
    });
  }
  return verdicts(byKey, analyseBrand, rivals);
}

/**
 * How one answer treats our brand (when `analyseBrand`) and each of
 * `rivals`, the tracked competitors it names, in ONE model call, never one
 * per competitor: the decision model with one question per brand, else the
 * chat models in turn, as analyzeSentimentStrict. Throws when every model
 * fails, with each step in `steps`.
 *
 * @param {string} responseText
 * @param {{ brandName: string, domains?: string[], aliases?: string[] }} brand
 * @param {{ analyseBrand: boolean, rivals: Array<{ id: string, name: string, domain?: string, aliases?: string[], aliasDomains?: string[] }>, onUsage?: Function }} options
 * @returns {Promise<{ brand: { sentiment: string, confidence: number, reason: string } | null, rivals: Map<string, { sentiment: string, confidence: number, reason: string }> }>}
 */
export async function analyzeAnswerSentimentStrict(
  responseText,
  brand,
  { analyseBrand, rivals, onUsage },
) {
  const read = rivals.slice(0, MAX_RIVALS_PER_ANALYSIS);
  const steps = [];
  if (!process.env.SENTIMENT_MODEL && isDeciderConfigured()) {
    try {
      return await answerSentimentByDecider(responseText, brand, analyseBrand, read);
    } catch (err) {
      logger.warn({ err }, '[sentiment-ai] decision model failed, falling back to the chat model');
      steps.push(failureStep('decider', deciderProvider(), err));
    }
  }

  const chatModels = sentimentChatModels();
  let lastError;
  for (const [i, chatModel] of chatModels.entries()) {
    try {
      return await answerSentimentByChatModel(
        responseText,
        brand,
        analyseBrand,
        read,
        chatModel,
        onUsage,
      );
    } catch (err) {
      lastError = err;
      steps.push(failureStep('chat', chatModel, err));
      if (i < chatModels.length - 1) {
        logger.warn(
          { err, model: chatModel },
          '[sentiment-ai] chat model failed, falling back to the default',
        );
      }
    }
  }
  const failure = new Error(steps.map(describeFailureStep).join('; '), { cause: lastError });
  failure.steps = steps;
  throw failure;
}

/**
 * analyzeAnswerSentimentStrict for tracking: never throws. A failure gives
 * our brand (when asked) the failed neutral analyzeSentimentAI gives, and no
 * competitor a verdict, with `failed`, `error` and `steps` on the result for
 * sentiment-failures.js.
 *
 * @returns {Promise<{ brand: object | null, rivals: Map<string, object>, failed?: true, error?: string, steps?: object[] }>}
 */
export async function analyzeAnswerSentimentAI(responseText, brand, { analyseBrand, rivals }) {
  try {
    return await analyzeAnswerSentimentStrict(responseText, brand, {
      analyseBrand,
      rivals,
      onUsage: (usage) => noteSentimentUsage(usage),
    });
  } catch (err) {
    logger.error({ err }, '[sentiment-ai] failed, falling back to neutral');
    const error = err?.steps ? err.message : failureReason(err);
    const steps = err?.steps ?? [];
    return {
      brand: analyseBrand
        ? {
            sentiment: 'neutral',
            confidence: 0,
            reason: 'Analysis failed',
            failed: true,
            error,
            steps,
          }
        : null,
      rivals: new Map(),
      failed: true,
      error,
      steps,
    };
  }
}
