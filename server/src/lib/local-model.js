import { logger } from './logger.js';

/**
 * The local model: an OpenAI-compatible server the operator runs (Ollama,
 * LM Studio, vLLM), at LOCAL_AI_BASE_URL (ai-provider.js `local`). It answers
 * the analysis calls whose own model has no key on this server, so an install
 * without any AI key runs them all on it. Without LOCAL_AI_BASE_URL every
 * call keeps the model it names.
 */

/** The key each hosted provider needs, by its name in "provider/model". */
const PROVIDER_KEYS = Object.freeze({
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
});

/** The local model unless DEFAULT_SUGGESTION_MODEL names one ("local/qwen3:8b"). */
const DEFAULT_LOCAL_MODEL = 'local/llama3.1';

/** A model the local server runs ("local/…"). */
export function isLocalModel(modelId) {
  return String(modelId ?? '').startsWith('local/');
}

/** The models already logged as answered by the local one: each is said once. */
const said = new Set();

/**
 * The model that answers a call for `modelId` ("provider/model"): that one,
 * or the local model when its provider has no key here and LOCAL_AI_BASE_URL
 * is set. A provider we don't know stays as it is, so resolveModel() still
 * says a mistyped one isn't configured.
 *
 * resolveModel() applies this to every call. Ask it too where the name counts
 * besides the call: what a call cost, what an answer is kept under, and
 * whether two names are one model.
 *
 * @param {string} modelId
 * @returns {string}
 */
export function effectiveModelId(modelId) {
  const key = PROVIDER_KEYS[String(modelId ?? '').split('/')[0]];
  if (!process.env.LOCAL_AI_BASE_URL || !key || process.env[key]) return modelId;
  const named = process.env.DEFAULT_SUGGESTION_MODEL;
  const model = isLocalModel(named) ? named : DEFAULT_LOCAL_MODEL;
  if (!said.has(modelId)) {
    said.add(modelId);
    logger.info({ asked: modelId, model }, '[ai] no key for this model: the local one answers');
  }
  return model;
}

/**
 * The models a call tries in turn, each once, as they answer here
 * (effectiveModelId). When the first is local, so are the rest: what someone
 * keeps on their own server doesn't go to a hosted one because it is down.
 *
 * @param {string[]} modelIds
 * @returns {string[]}
 */
export function modelsToTry(modelIds) {
  const models = [...new Set(modelIds.map(effectiveModelId))];
  return isLocalModel(models[0]) ? models.filter(isLocalModel) : models;
}
