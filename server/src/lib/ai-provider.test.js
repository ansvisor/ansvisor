import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// ai-provider.js builds its registry at import time from process.env, so each
// case sets the environment first and then imports a fresh module instance.
async function loadWith(env) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) process.env[key] = value;
  return import('./ai-provider.js');
}

const AI_KEYS = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'OPENROUTER_API_KEY',
  'OPENROUTER_BASE_URL',
  'LOCAL_AI_BASE_URL',
  'LOCAL_AI_API_KEY',
  'DEFAULT_SUGGESTION_MODEL',
];

const LOCAL = { LOCAL_AI_BASE_URL: 'http://localhost:11434/v1' };

/** A Chat Completions answer saying "ok". */
const okResponse = () =>
  new globalThis.Response(
    JSON.stringify({
      id: 'gen-1',
      object: 'chat.completion',
      created: 0,
      model: 'm',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

describe('ai-provider registry', () => {
  const saved = {};

  beforeEach(() => {
    for (const key of AI_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of AI_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    vi.resetModules();
  });

  it('registers openrouter only when its key is present', async () => {
    const without = await loadWith({});
    expect(without.getAvailableProviders()).not.toContain('openrouter');

    const withKey = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });
    expect(withKey.getAvailableProviders()).toContain('openrouter');
  });

  it('uses Chat Completions, not the Responses API, for openrouter', async () => {
    // OpenRouter does not implement /responses — @ai-sdk/openai's default call
    // would 404 there. Regression guard for that specific wiring.
    const { resolveModel } = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });
    const model = resolveModel('openrouter/anthropic/claude-haiku-4.5');

    expect(model.provider).toBe('openai.chat');
  });

  it('preserves namespaced model ids after the provider prefix', async () => {
    const { resolveModel } = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });

    expect(resolveModel('openrouter/anthropic/claude-haiku-4.5').modelId).toBe(
      'anthropic/claude-haiku-4.5',
    );
    expect(resolveModel('openrouter/google/gemini-3-flash').modelId).toBe('google/gemini-3-flash');
  });

  it('still routes first-party providers to their own SDKs', async () => {
    const { resolveModel } = await loadWith({ ANTHROPIC_API_KEY: 'sk-ant-test' });

    expect(resolveModel('anthropic/claude-haiku-4-5').provider).toBe('anthropic.messages');
  });

  it('defaults to Gemini 3 Flash, not the retired openai/gpt-5-mini', async () => {
    const { resolveModel } = await loadWith({
      GOOGLE_GENERATIVE_AI_API_KEY: 'g-test',
      OPENAI_API_KEY: 'sk-test',
    });

    expect(resolveModel().modelId).toBe('gemini-3-flash-preview');

    const pinned = await loadWith({ DEFAULT_SUGGESTION_MODEL: 'openai/gpt-5' });
    expect(pinned.resolveModel().modelId).toBe('gpt-5');
  });

  it('names the configured providers when an unknown one is requested', async () => {
    const { resolveModel } = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });

    expect(() => resolveModel('mistral/large')).toThrow(/not configured.*openrouter/s);
  });

  it('attaches each first-party provider its own hosted web search tool', async () => {
    const { webSearchTools } = await loadWith({
      GOOGLE_GENERATIVE_AI_API_KEY: 'g-test',
      OPENAI_API_KEY: 'sk-test',
      ANTHROPIC_API_KEY: 'sk-ant-test',
    });

    expect(webSearchTools('google/gemini-3-flash-preview').google_search.id).toBe(
      'google.google_search',
    );
    expect(webSearchTools('openai/gpt-5-mini').web_search.id).toBe('openai.web_search');
    expect(webSearchTools('anthropic/claude-haiku-4-5').web_search.id).toBe(
      'anthropic.web_search_20250305',
    );
    // Claude Haiku 5.5 takes the basic version; a call may cap its searches.
    expect(webSearchTools('anthropic/claude-haiku-5-5').web_search.args).toEqual({ maxUses: 5 });
    expect(webSearchTools('anthropic/claude-haiku-5-5', { maxUses: 3 }).web_search.args).toEqual({
      maxUses: 3,
    });
  });

  it('asks OpenRouter for providers that keep no data on every call', async () => {
    const fetchMock = vi.fn(
      async () =>
        new globalThis.Response(
          JSON.stringify({
            id: 'gen-1',
            object: 'chat.completion',
            created: 0,
            model: 'anthropic/claude-haiku-4.5',
            choices: [
              { index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' },
            ],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { resolveModel } = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });
      const { generateText } = await import('ai');

      const { text } = await generateText({
        model: resolveModel('openrouter/anthropic/claude-haiku-4.5'),
        prompt: 'Hi',
      });

      expect(text).toBe('ok');
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe('https://openrouter.ai/api/v1/chat/completions');
      const body = JSON.parse(init.body);
      expect(body.provider.data_collection).toBe('deny');
      expect(body.model).toBe('anthropic/claude-haiku-4.5');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('has no search tool for openrouter or an unconfigured provider', async () => {
    const { webSearchTools } = await loadWith({ OPENROUTER_API_KEY: 'sk-or-test' });

    expect(webSearchTools('openrouter/google/gemini-3-flash')).toBeNull();
    expect(webSearchTools('google/gemini-3-flash-preview')).toBeNull();
  });

  it('registers local only when its address is set', async () => {
    const without = await loadWith({ LOCAL_AI_API_KEY: 'k' });
    expect(without.getAvailableProviders()).not.toContain('local');
    expect(() => without.resolveModel('local/llama3.1')).toThrow(/"local" is not configured/);

    const withAddress = await loadWith(LOCAL);
    expect(withAddress.getAvailableProviders()).toEqual(['local']);
    expect(withAddress.resolveModel('local/llama3.1').provider).toBe('openai.chat');
    // Ollama's names can hold a slash of their own.
    expect(withAddress.resolveModel('local/hf.co/acme/llama:Q4_K_M').modelId).toBe(
      'hf.co/acme/llama:Q4_K_M',
    );
  });

  it('answers every analysis call with the local model when only its address is set', async () => {
    const { resolveModel, webSearchTools } = await loadWith(LOCAL);

    for (const asked of [
      undefined,
      'google/gemini-3-flash-preview',
      'google/gemini-3.8-flash',
      'openrouter/google/gemini-3.8-flash',
      'anthropic/claude-haiku-5-5',
      'openai/gpt-5',
    ]) {
      const model = resolveModel(asked);
      expect([asked, model.provider, model.modelId]).toEqual([asked, 'openai.chat', 'llama3.1']);
    }
    // No hosted search goes along: the local server couldn't run it.
    expect(webSearchTools('google/gemini-3-flash-preview')).toBeNull();
  });

  it('answers with the local model DEFAULT_SUGGESTION_MODEL names, and keeps a provider with a key', async () => {
    const { resolveModel } = await loadWith({
      ...LOCAL,
      DEFAULT_SUGGESTION_MODEL: 'local/qwen3:8b',
      ANTHROPIC_API_KEY: 'sk-ant-test',
    });

    expect(resolveModel().modelId).toBe('qwen3:8b');
    expect(resolveModel('google/gemini-3-flash-preview').modelId).toBe('qwen3:8b');
    expect(resolveModel('anthropic/claude-haiku-4-5').provider).toBe('anthropic.messages');
  });

  it('still refuses a provider it does not know with a local model set', async () => {
    const { resolveModel } = await loadWith(LOCAL);

    expect(() => resolveModel('gogle/gemini-3-flash')).toThrow(/"gogle" is not configured.*local/);
  });

  it('sends a local call to its address, with LOCAL_AI_API_KEY when there is one', async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { generateText } = await import('ai');
      const ask = async (env) => {
        const { resolveModel } = await loadWith(env);
        return generateText({ model: resolveModel('google/gemini-3-flash-preview'), prompt: 'Hi' });
      };

      expect((await ask(LOCAL)).text).toBe('ok');
      await ask({ ...LOCAL, LOCAL_AI_API_KEY: 'secret' });

      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toBe('http://localhost:11434/v1/chat/completions');
      expect(JSON.parse(init.body).model).toBe('llama3.1');
      const sent = new globalThis.Headers(fetchMock.mock.calls[1][1].headers);
      expect(sent.get('authorization')).toBe('Bearer secret');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says where it looked when the local server is unreachable, and asks once', async () => {
    // What Node gives when nothing listens on either of localhost's addresses:
    // an AggregateError whose message is empty.
    const refused = Object.assign(new AggregateError([]), { code: 'ECONNREFUSED' });
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed', { cause: refused });
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const { resolveModel } = await loadWith(LOCAL);
      const { generateText } = await import('ai');

      await expect(generateText({ model: resolveModel(), prompt: 'Hi' })).rejects.toThrow(
        "The local AI server at http://localhost:11434/v1 (LOCAL_AI_BASE_URL) didn't answer: ECONNREFUSED",
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the error of a local call stopped by the caller's time limit", async () => {
    vi.stubGlobal(
      'fetch',
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    try {
      const { resolveModel } = await loadWith(LOCAL);
      const { generateText } = await import('ai');

      await expect(
        generateText({
          model: resolveModel(),
          prompt: 'Hi',
          abortSignal: globalThis.AbortSignal.timeout(5),
        }),
      ).rejects.toMatchObject({ name: 'TimeoutError' });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('openRouterFetch', () => {
  const post = (body) => ({ method: 'POST', body });

  it('adds data_collection deny to a JSON body without a provider', async () => {
    const own = vi.fn(async () => 'sent');
    const { openRouterFetch, OPENROUTER_ROUTING } = await import('./ai-provider.js');

    await openRouterFetch(OPENROUTER_ROUTING, own)('https://x', post('{"model":"m"}'));

    expect(JSON.parse(own.mock.calls[0][1].body)).toEqual({
      model: 'm',
      provider: { data_collection: 'deny' },
    });
  });

  it("keeps the body's own provider settings and denies data collection over them", async () => {
    const own = vi.fn(async () => 'sent');
    const { openRouterFetch, OPENROUTER_ROUTING } = await import('./ai-provider.js');
    const body = { model: 'm', provider: { order: ['azure'], data_collection: 'allow' } };

    await openRouterFetch(OPENROUTER_ROUTING, own)('https://x', post(JSON.stringify(body)));

    expect(JSON.parse(own.mock.calls[0][1].body).provider).toEqual({
      order: ['azure'],
      data_collection: 'deny',
    });
  });

  it('sends a body that is not JSON, or no body, as it is', async () => {
    const own = vi.fn(async () => 'sent');
    const { openRouterFetch, OPENROUTER_ROUTING } = await import('./ai-provider.js');
    const send = openRouterFetch(OPENROUTER_ROUTING, own);

    await send('https://x', post('not json'));
    await send('https://x', { method: 'GET' });

    expect(own.mock.calls[0][1].body).toBe('not json');
    expect(own.mock.calls[1][1]).toEqual({ method: 'GET' });
  });
});
