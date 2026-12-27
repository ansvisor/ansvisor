import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock('./logger.js', () => ({ logger }));

const { effectiveModelId, isLocalModel, modelsToTry } = await import('./local-model.js');

const GEMINI = 'google/gemini-3-flash-preview';
const HAIKU = 'anthropic/claude-haiku-5-5';

/** A server with LOCAL_AI_BASE_URL and no AI key, whatever the machine running the tests has. */
beforeEach(() => {
  for (const key of [
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GOOGLE_GENERATIVE_AI_API_KEY',
    'OPENROUTER_API_KEY',
    'DEFAULT_SUGGESTION_MODEL',
  ]) {
    vi.stubEnv(key, '');
  }
  vi.stubEnv('LOCAL_AI_BASE_URL', 'http://localhost:11434/v1');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('effectiveModelId', () => {
  it('is the local model for every hosted model without a key', () => {
    for (const id of [GEMINI, HAIKU, 'openai/gpt-6-luna', 'openrouter/google/gemini-3.8-flash']) {
      expect(effectiveModelId(id)).toBe('local/llama3.1');
    }
  });

  it('is the one DEFAULT_SUGGESTION_MODEL names when that is local', () => {
    vi.stubEnv('DEFAULT_SUGGESTION_MODEL', 'local/qwen3:8b');
    expect(effectiveModelId(GEMINI)).toBe('local/qwen3:8b');

    // As .env.example sets it: a hosted model, so not the local one's name.
    vi.stubEnv('DEFAULT_SUGGESTION_MODEL', GEMINI);
    expect(effectiveModelId(GEMINI)).toBe('local/llama3.1');
  });

  it('leaves a model whose provider has a key, and a local one, as they are', () => {
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'g-test');

    expect(effectiveModelId(GEMINI)).toBe(GEMINI);
    expect(effectiveModelId(HAIKU)).toBe('local/llama3.1');
    expect(effectiveModelId('local/qwen3:8b')).toBe('local/qwen3:8b');
  });

  it('says which model it answers for, once each', () => {
    logger.info.mockClear();
    effectiveModelId('openai/gpt-said-once');
    effectiveModelId('openai/gpt-said-once');
    effectiveModelId('local/qwen3:8b');

    expect(logger.info.mock.calls).toEqual([
      [{ asked: 'openai/gpt-said-once', model: 'local/llama3.1' }, expect.any(String)],
    ]);
  });

  it('changes nothing without LOCAL_AI_BASE_URL', () => {
    vi.stubEnv('LOCAL_AI_BASE_URL', '');
    vi.stubEnv('DEFAULT_SUGGESTION_MODEL', 'local/qwen3:8b');

    expect(effectiveModelId(GEMINI)).toBe(GEMINI);
    expect(effectiveModelId(HAIKU)).toBe(HAIKU);
  });

  it('leaves a provider nobody knows for resolveModel to refuse, never hides a typo', () => {
    expect(effectiveModelId('gogle/gemini-3-flash-preview')).toBe('gogle/gemini-3-flash-preview');
    expect(effectiveModelId('llama3.1')).toBe('llama3.1');
    expect(effectiveModelId(undefined)).toBeUndefined();
  });
});

describe('isLocalModel', () => {
  it('is a model id with the local/ prefix', () => {
    expect(isLocalModel('local/llama3.1')).toBe(true);
    expect(isLocalModel('openrouter/local/llama3.1')).toBe(false);
    expect(isLocalModel(null)).toBe(false);
  });
});

describe('modelsToTry', () => {
  it('tries the local model once, however many names it answers for', () => {
    expect(modelsToTry([HAIKU, GEMINI])).toEqual(['local/llama3.1']);
  });

  it('falls back from a hosted model to the local one', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    expect(modelsToTry([HAIKU, GEMINI])).toEqual([HAIKU, 'local/llama3.1']);
  });

  it('never falls back from the local model to a hosted one', () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-test');
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'g-test');
    expect(modelsToTry(['local/qwen3:8b', HAIKU, GEMINI])).toEqual(['local/qwen3:8b']);
  });

  it('keeps the list as it is without LOCAL_AI_BASE_URL, each model once', () => {
    vi.stubEnv('LOCAL_AI_BASE_URL', '');
    expect(modelsToTry([HAIKU, GEMINI, GEMINI])).toEqual([HAIKU, GEMINI]);
  });
});
