import { setTimeout as pause } from 'node:timers/promises';
import Anthropic from '@anthropic-ai/sdk';
import { generateObject } from 'ai';
import { z } from 'zod';
import { OPENROUTER_ROUTING, getAvailableProviders, resolveModel } from '../ai-provider.js';
import { effectiveModelId, isLocalModel } from '../local-model.js';
import { logger } from '../logger.js';
import { claudeJsonSchema, isClaude } from '../structured-output.js';
import { openRouterId } from './own-models.js';
import { busyOf, ourTurn } from './turns.js';

/** The model the simulation reads with, answers and pages, and how it is asked. */

/** Reads as well as a person on our test answers, at the lowest price. */
export const READ_CLAUDE = 'anthropic/claude-haiku-5-5';

/**
 * The model a simulation runs on: the one `chosen`, else Claude Haiku where a
 * key of ours reaches it, else the local model. Null without any: no other
 * model was tried on what the simulation reads.
 */
export function ourModelId(chosen, providers = getAvailableProviders()) {
  if (chosen?.trim()) return effectiveModelId(chosen.trim());
  if (providers.includes('openrouter') || providers.includes('anthropic')) return READ_CLAUDE;
  const local = effectiveModelId(READ_CLAUDE);
  return isLocalModel(local) ? local : null;
}

/** SIMULATION_READ_MODEL, else ourModelId's own. */
export const readModelId = (env = process.env, providers = getAvailableProviders()) =>
  ourModelId(env.SIMULATION_READ_MODEL, providers);

const MAX_TOKENS = 4_000;
const TIMEOUT_MS = 60_000;

/**
 * The ways to the same Claude model, in turn: Anthropic itself, then
 * OpenRouter. OpenRouter takes Anthropic's own request (/v1/messages), so both get
 * the same one: no thinking, the same schema. What is kept and counted goes
 * by the model, never by the way.
 */
const WAYS = [
  {
    name: 'anthropic',
    key: () => process.env.ANTHROPIC_API_KEY,
    open: (key) => new Anthropic({ apiKey: key, maxRetries: 0 }),
    request: (modelId) => ({ model: modelId.slice('anthropic/'.length) }),
  },
  {
    name: 'openrouter',
    key: () => process.env.OPENROUTER_API_KEY,
    open: (key) =>
      new Anthropic({
        apiKey: null,
        authToken: key,
        baseURL: (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(
          /\/v1\/?$/,
          '',
        ),
        defaultHeaders: {
          'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'https://ansvisor.com',
          'X-Title': process.env.OPENROUTER_SITE_NAME || 'Ansvisor',
        },
        maxRetries: 0,
      }),
    request: (modelId) => ({
      model: openRouterId(modelId),
      // Only where nothing is kept, and where the schema is really enforced.
      provider: { ...OPENROUTER_ROUTING, require_parameters: true },
    }),
  },
];
const clients = new Map();
/** Until when a way that failed is left alone, by its name, and whether its key was why. */
const resting = new Map();
/** A key turned down or out of credit isn't mended in a minute. */
const KEY_REST_MS = 5 * 60_000;
const DOWN_REST_MS = 60_000;

/** Anthropic says it with a 400, as of a request it can't take. */
const outOfCredit = (err) => err?.status === 400 && /credit balance/i.test(err.message);

/**
 * How long to leave a way alone after this failure; null when the other way
 * would fail too, or only has to wait (429).
 */
function restAfter(err) {
  if (err instanceof Anthropic.APIConnectionError) return DOWN_REST_MS;
  if ([401, 402, 403].includes(err?.status) || outOfCredit(err)) return KEY_REST_MS;
  return err?.status === 404 || err?.status === 408 || err?.status >= 500 ? DOWN_REST_MS : null;
}

/** Tries of one request, all ways together, and the pause before one on a way that just failed. */
const TRIES = 3;
const BREATH_MS = 1_000;

/**
 * One request by the first way open, by the next when that one is down. One
 * that only has to wait is thrown as it is: it goes back in the line (turns.js).
 */
async function sendClaude(modelId, body, options) {
  const open = WAYS.filter((way) => way.key());
  if (!open.length) throw new Error('simulation: no key for the reading model');
  const rests = (way) => resting.get(way.name)?.until > Date.now();
  // The next to ask: one that works, else one that may be back in a moment.
  const next = () =>
    open.find((way) => !rests(way)) ?? open.find((way) => !resting.get(way.name).key);
  let way = next() ?? open[0];
  for (let tries = 1; ; tries += 1) {
    try {
      if (!clients.has(way.name)) clients.set(way.name, way.open(way.key()));
      const message = await clients
        .get(way.name)
        .messages.create({ ...body, ...way.request(modelId) }, options);
      // OpenRouter can answer 200 with nothing but an error.
      if (!Array.isArray(message?.content))
        throw Object.assign(new Error('simulation: no answer from the model'), { status: 502 });
      resting.delete(way.name);
      return message;
    } catch (err) {
      const rest = restAfter(err);
      if (rest === null || busyOf(err)) throw err;
      resting.set(way.name, { until: Date.now() + rest, key: rest === KEY_REST_MS });
      const then = next();
      if (tries >= TRIES || !then) throw err;
      logger.warn(
        { way: way.name, status: err.status, then: then.name },
        'simulation: model asked again',
      );
      way = then;
      if (rests(way)) await pause(BREATH_MS);
    }
  }
}

/**
 * Asks Claude through its own SDK: the AI SDK drops `thinking: disabled`, and
 * thinking doubles what a reading costs without reading better.
 */
async function askClaude({
  modelId,
  system,
  schema,
  prompt,
  thinks = false,
  maxTokens = MAX_TOKENS,
  timeoutMs = TIMEOUT_MS,
}) {
  const message = await sendClaude(
    modelId,
    {
      max_tokens: maxTokens,
      ...(!thinks && { thinking: { type: 'disabled' } }),
      system,
      messages: [{ role: 'user', content: prompt }],
      output_config: {
        format: { type: 'json_schema', schema: claudeJsonSchema(z.toJSONSchema(schema)) },
      },
    },
    { timeout: timeoutMs },
  );
  const usage = {
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
  };
  let object = null;
  if (message.stop_reason === 'end_turn') {
    try {
      const text = message.content.find((block) => block.type === 'text')?.text ?? '';
      object = schema.parse(JSON.parse(text));
    } catch {
      object = null;
    }
  }
  return { object, usage };
}

async function askOther({ modelId, system, schema, prompt, timeoutMs = TIMEOUT_MS }) {
  if (!modelId) throw new Error('simulation: no model to ask');
  const { object, usage } = await generateObject({
    model: resolveModel(modelId),
    schema,
    system,
    prompt,
    abortSignal: AbortSignal.timeout(timeoutMs),
  });
  return { object, usage };
}

/**
 * Asks the model when it is the brand's turn (turns.js).
 *
 * @param {{ modelId: string, system: string, schema: z.ZodType, prompt: string, thinks?: boolean,
 *   maxTokens?: number, timeoutMs?: number }} question - `thinks`, and `maxTokens` with it, for
 *   what is written rather than read; for Claude alone
 * @returns {Promise<{ object: object | null, usage: object }>} `object` is null when the
 *   model's notes can't be used (cut short, declined)
 */
export const askModel = (question) =>
  ourTurn(() => (isClaude(question.modelId) ? askClaude : askOther)(question));

/** Its letters and numbers alone: a model copies words well, dashes and quotation marks less so. */
export const flat = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$€£₺]+/gu, ' ')
    .trim();
