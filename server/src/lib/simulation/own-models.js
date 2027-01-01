import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { generateObject, NoObjectGeneratedError } from 'ai';
import { OPENROUTER_ROUTING, openRouterFetch } from '../ai-provider.js';
import { claudeSchema } from '../structured-output.js';

/**
 * The models a workspace may have its simulations read by on its own AI key
 * (reader.js), and how each is called. Prices are the makers' list prices in
 * USD per million tokens (31 Dec 2026), for what a run is told to have spent;
 * a prompt longer than `long.over` tokens costs its `long` rate.
 *
 * `strength` is told to the person: how it compares to the others of its maker.
 */
export const OWN_MODELS = [
  {
    id: 'anthropic/claude-opus-5-6',
    label: 'Claude Opus 5.6',
    strength: 'careful',
    price: { input: 4, output: 20 },
  },
  {
    id: 'anthropic/claude-sonnet-5-6',
    label: 'Claude Sonnet 5.6',
    strength: 'cheaper',
    price: { input: 2, output: 10 },
  },
  {
    id: 'openai/gpt-6.1-sol',
    label: 'GPT-6.1 Sol',
    strength: 'careful',
    price: { input: 2, output: 10, long: { over: 272_000, input: 4, output: 15 } },
  },
  {
    id: 'openai/gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    strength: 'cheaper',
    price: { input: 1, output: 5, long: { over: 272_000, input: 2, output: 7.5 } },
  },
  {
    id: 'google/gemini-4-argon',
    label: 'Gemini 4 Argon',
    strength: 'careful',
    price: { input: 4, output: 20 },
  },
  {
    // Its price from 1 January 2027.
    id: 'google/gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    strength: 'cheaper',
    price: { input: 1.5, output: 7.5 },
  },
];

const makerOf = (id) => id.split('/')[0];

/** The models a provider's key can run: its own; Azure runs OpenAI's, OpenRouter all of them. */
export function modelsOf(provider) {
  if (provider === 'openrouter') return OWN_MODELS;
  const maker = provider === 'azure' ? 'openai' : provider;
  return OWN_MODELS.filter((m) => makerOf(m.id) === maker);
}

/** A model a provider's key can run; null for any other. */
export const ownModel = (provider, id) => modelsOf(provider).find((m) => m.id === id) ?? null;

/** What one call costs at the list price. */
export function ownCostUsd({ price }, usage) {
  const input = Number(usage?.inputTokens) || 0;
  const output = Number(usage?.outputTokens) || 0;
  const rate = price.long && input > price.long.over ? price.long : price;
  return (input * rate.input + output * rate.output) / 1_000_000;
}

/** Little thinking: a reading copies what an answer says. */
const LITTLE = {
  // Nothing is kept at the provider.
  openai: { reasoningEffort: 'low', store: false },
  google: { thinkingConfig: { thinkingLevel: 'low' } },
};

/** OpenRouter writes Claude's versions with a dot. */
export const openRouterId = (id) => id.replace(/^(anthropic\/.+)-(\d+)-(\d+)$/, '$1-$2.$3');

/**
 * A provider's model on the workspace's key, for the AI SDK.
 *
 * @param {{ provider: string, id: string, apiKey: string, endpoint?: string, deployment?: string }} how
 * @returns {{ model: object, providerOptions: object }}
 */
export function ownSdkModel({ provider, id, apiKey, endpoint, deployment }) {
  const name = id.slice(id.indexOf('/') + 1);
  switch (provider) {
    case 'anthropic':
      return {
        model: createAnthropic({ apiKey })(name),
        providerOptions: { anthropic: { structuredOutputMode: 'outputFormat', effort: 'low' } },
      };
    case 'openai':
      return {
        model: createOpenAI({ apiKey })(name),
        providerOptions: { openai: LITTLE.openai },
      };
    case 'google':
      return {
        model: createGoogleGenerativeAI({ apiKey })(name),
        providerOptions: { google: LITTLE.google },
      };
    case 'azure':
      // Azure's v1 API is OpenAI's, at the resource's own address (checked when it was saved).
      return {
        model: createOpenAI({
          apiKey,
          baseURL: `${endpoint}/openai/v1`,
          headers: { 'api-key': apiKey },
        })(deployment),
        providerOptions: { openai: LITTLE.openai },
      };
    case 'openrouter':
      return {
        model: createOpenAI({
          apiKey,
          baseURL: 'https://openrouter.ai/api/v1',
          headers: { 'HTTP-Referer': 'https://ansvisor.com', 'X-Title': 'Ansvisor' },
          fetch: openRouterFetch(OPENROUTER_ROUTING),
        }).chat(openRouterId(id)),
        providerOptions: { openai: { reasoningEffort: 'low' } },
      };
    default:
      throw new Error('Unknown AI provider');
  }
}

/** Room for the notes and the model's thinking, which counts toward it. */
const MAX_TOKENS = 16_000;
const TIMEOUT_MS = 120_000;

/**
 * Asks a model on the workspace's key, as ask-model.js asks ours. The answer
 * to a declined or cut short question is null, with what it used: no other
 * model is asked in its place.
 *
 * @param {object} how - ownSdkModel's
 * @param {{ system: string, schema: import('zod').ZodType, prompt: string }} question
 * @returns {Promise<{ object: object | null, usage: object }>}
 */
export async function askOwnModel(how, { system, schema, prompt }) {
  try {
    const { object, usage } = await generateObject({
      ...ownSdkModel(how),
      schema: makerOf(how.id) === 'anthropic' ? claudeSchema(schema) : schema,
      system,
      prompt,
      maxOutputTokens: MAX_TOKENS,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { object, usage };
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(err) && err.usage)
      return { object: null, usage: err.usage };
    throw err;
  }
}
