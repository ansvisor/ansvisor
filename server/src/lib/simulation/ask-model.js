import Anthropic from '@anthropic-ai/sdk';
import { generateObject } from 'ai';
import { z } from 'zod';
import { getAvailableProviders, resolveModel } from '../ai-provider.js';
import { effectiveModelId } from '../local-model.js';
import { DEFAULT_SENTIMENT_MODEL } from '../sentiment.js';
import { claudeJsonSchema, isClaude } from '../structured-output.js';

/** The model the simulation reads with, answers and pages, and how it is asked. */

/** Reads as well as a person on our test answers, at the lowest price. */
export const READ_CLAUDE = 'anthropic/claude-haiku-5-5';

/** SIMULATION_READ_MODEL, else Claude Haiku with an Anthropic key, else the sentiment model. */
export function readModelId(env = process.env, providers = getAvailableProviders()) {
  const chosen = env.SIMULATION_READ_MODEL?.trim();
  const own = providers.includes('anthropic') ? READ_CLAUDE : DEFAULT_SENTIMENT_MODEL;
  return effectiveModelId(chosen || own);
}

const MAX_TOKENS = 4_000;
const TIMEOUT_MS = 60_000;

let client;

/**
 * Asks Claude through its own SDK: the AI SDK drops `thinking: disabled`, and
 * thinking doubles what a reading costs without reading better.
 */
async function askClaude({ modelId, system, schema, prompt }) {
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 3 });
  const message = await client.messages.create(
    {
      model: modelId.slice('anthropic/'.length),
      max_tokens: MAX_TOKENS,
      thinking: { type: 'disabled' },
      system,
      messages: [{ role: 'user', content: prompt }],
      output_config: {
        format: { type: 'json_schema', schema: claudeJsonSchema(z.toJSONSchema(schema)) },
      },
    },
    { timeout: TIMEOUT_MS },
  );
  const usage = {
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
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

async function askOther({ modelId, system, schema, prompt }) {
  const { object, usage } = await generateObject({
    model: resolveModel(modelId),
    schema,
    system,
    prompt,
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { object, usage };
}

/**
 * @param {{ modelId: string, system: string, schema: z.ZodType, prompt: string }} question
 * @returns {Promise<{ object: object | null, usage: object }>} `object` is null when the
 *   model's notes can't be used (cut short, declined)
 */
export const askModel = (question) => (isClaude(question.modelId) ? askClaude : askOther)(question);

/** Its letters and numbers alone: a model copies words well, dashes and quotation marks less so. */
export const flat = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}$€£₺]+/gu, ' ')
    .trim();
