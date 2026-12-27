import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { z } from 'zod';

const generateObject = vi.fn();
const resolveModel = vi.fn();
const decide = vi.fn();
/**
 * The providers with a key, as getAvailableProviders answers: no Anthropic
 * key, so Gemini is the default (the Claude Haiku cases add it).
 */
let available = ['openai', 'google', 'openrouter'];

// The real schema helpers: Claude's structured output builds its schema with them.
vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal()),
  generateObject: (...args) => generateObject(...args),
}));
vi.mock('./ai-provider.js', () => ({
  resolveModel: (...args) => resolveModel(...args),
  getAvailableProviders: () => available,
}));
vi.mock('./decider.js', () => ({
  decide: (...args) => decide(...args),
  deciderProvider: () => 'openrouter',
  isDeciderConfigured: () => Boolean(process.env.OPENROUTER_API_KEY),
}));
vi.mock('./logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

const {
  analyzeSentimentAI,
  analyzeSentimentStrict,
  brandExcerpt,
  failureReason,
  sentimentChatModel,
  sentimentChatModels,
  sentimentProviderOptions,
  sentimentSchema,
  sentimentUsage,
} = await import('./sentiment.js');
const { resetSentimentFailures, sentimentTally } = await import('./sentiment-failures.js');

const ORIGINAL_ENV = {
  SENTIMENT_MODEL: process.env.SENTIMENT_MODEL,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  LOCAL_AI_BASE_URL: process.env.LOCAL_AI_BASE_URL,
};

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

describe('analyzeSentimentAI', () => {
  beforeEach(() => {
    generateObject.mockReset();
    resolveModel.mockReset();
    decide.mockReset();
    resolveModel.mockReturnValue({ id: 'stub-model' });
    available = ['openai', 'google', 'openrouter'];
    delete process.env.SENTIMENT_MODEL;
    delete process.env.OPENROUTER_API_KEY;
  });

  afterEach(restoreEnv);

  it('runs on Gemini 3 Flash when SENTIMENT_MODEL is unset', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended first' },
    });

    await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    // openai/gpt-5-mini, the old default, was retired by OpenAI in Dec 2026.
    expect(resolveModel.mock.calls.map(([model]) => model)).toEqual([
      'google/gemini-3-flash-preview',
    ]);
  });

  it('falls back to the default when SENTIMENT_MODEL names a retired model', async () => {
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    generateObject
      .mockRejectedValueOnce(
        Object.assign(new Error('The model `gpt-5-mini` has been deprecated'), { statusCode: 404 }),
      )
      .mockResolvedValueOnce({
        object: { sentiment: 'positive', confidence: 0.8, reason: 'Recommended' },
      });

    const result = await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(resolveModel.mock.calls.map(([model]) => model)).toEqual([
      'openai/gpt-5-mini',
      'google/gemini-3-flash-preview',
    ]);
    // An answer from the fallback is an answer: no failure mark.
    expect(result).toEqual({ sentiment: 'positive', confidence: 0.8, reason: 'Recommended' });
  });

  it('asks Gemini to think at the low level, and no other model', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended first' },
    });

    await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(generateObject.mock.calls[0][0].providerOptions).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'low' } },
    });

    generateObject.mockClear();
    process.env.SENTIMENT_MODEL = 'openai/gpt-5';
    await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(generateObject.mock.calls[0][0]).not.toHaveProperty('providerOptions');
  });

  it('runs on Claude Haiku where the server has an Anthropic key', async () => {
    available = ['openai', 'anthropic', 'google', 'openrouter'];
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended first' },
    });

    const result = await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(resolveModel.mock.calls.map(([model]) => model)).toEqual(['anthropic/claude-haiku-5-5']);
    // Claude's structured output and a token limit, not Gemini's thinking setting.
    const call = generateObject.mock.calls[0][0];
    expect(call.providerOptions).toEqual({ anthropic: { structuredOutputMode: 'outputFormat' } });
    expect(call.maxOutputTokens).toBe(8000);
    expect(result).toEqual({ sentiment: 'positive', confidence: 0.9, reason: 'Recommended first' });
  });

  it('tells Claude Haiku and Gemini what each answer means, as the decision model is told', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Listed among the best' },
    });
    for (const providers of [['anthropic'], ['google']]) {
      available = providers;
      generateObject.mockClear();
      await analyzeSentimentAI('The best options are Acme Coffee and Crema Club.', 'Acme Coffee');
      const { system } = generateObject.mock.calls[0][0];
      // Listing the brand among the best options is positive, not neutral.
      expect(system).toContain(
        '- positive: The response recommends the brand, lists or ranks it among the suggested or best options',
      );
      expect(system).toContain('- neutral: The response mentions the brand only as a source');
      expect(system).toContain('- negative: The response criticises the brand');
      expect(system).toContain('not other brands');
    }
  });

  it('falls back to Gemini when Claude Haiku fails', async () => {
    available = ['openai', 'anthropic', 'google', 'openrouter'];
    generateObject
      .mockRejectedValueOnce(Object.assign(new Error('Overloaded'), { statusCode: 529 }))
      .mockResolvedValueOnce({
        object: { sentiment: 'negative', confidence: 0.7, reason: 'Called overpriced' },
      });

    const result = await analyzeSentimentAI('Acme Coffee is overpriced.', 'Acme Coffee');

    expect(resolveModel.mock.calls.map(([model]) => model)).toEqual([
      'anthropic/claude-haiku-5-5',
      'google/gemini-3-flash-preview',
    ]);
    expect(generateObject.mock.calls[1][0].providerOptions).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'low' } },
    });
    expect(result.sentiment).toBe('negative');
  });

  it("doesn't call another model when SENTIMENT_MODEL answers", async () => {
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: 0.5, reason: 'ok' },
    });

    await analyzeSentimentAI('Acme Coffee.', 'Acme Coffee');

    expect(resolveModel.mock.calls.map(([model]) => model)).toEqual(['openai/gpt-5-mini']);
  });

  it('routes to any configured provider — no OpenAI key required', async () => {
    process.env.SENTIMENT_MODEL = 'anthropic/claude-haiku-4-5';
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: 0.4, reason: 'Listed among others' },
    });

    const result = await analyzeSentimentAI('Several roasters exist.', 'Acme Coffee');

    expect(resolveModel).toHaveBeenCalledWith('anthropic/claude-haiku-4-5');
    expect(result.sentiment).toBe('neutral');
  });

  it('accepts nested OpenRouter model ids verbatim', async () => {
    process.env.SENTIMENT_MODEL = 'openrouter/anthropic/claude-haiku-4.5';
    generateObject.mockResolvedValue({
      object: { sentiment: 'negative', confidence: 0.7, reason: 'Called overpriced' },
    });

    await analyzeSentimentAI('Acme Coffee is overpriced.', 'Acme Coffee');

    expect(resolveModel).toHaveBeenCalledWith('openrouter/anthropic/claude-haiku-4.5');
  });

  it('sends the first 3000 chars when the brand is never named, as before', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: 0.5, reason: 'ok' },
    });

    await analyzeSentimentAI('x'.repeat(5000), 'Acme Coffee');

    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('x'.repeat(3000));
    expect(prompt).not.toContain('x'.repeat(3001));
  });

  it('degrades to neutral instead of throwing when the model call fails', async () => {
    generateObject.mockRejectedValue(new Error('rate limited'));

    const result = await analyzeSentimentAI('Acme Coffee is great.', 'Acme Coffee');

    // A neutral that stands for a failure says so, and why, for the caller to count.
    expect(result).toEqual({
      sentiment: 'neutral',
      confidence: 0,
      reason: 'Analysis failed',
      failed: true,
      error: 'chat model (google/gemini-3-flash-preview): rate limited',
      steps: [
        {
          step: 'chat',
          provider: 'google',
          model: 'gemini-3-flash-preview',
          status: null,
          message: 'rate limited',
        },
      ],
    });
  });

  it('degrades to neutral when the provider is not configured at all', async () => {
    resolveModel.mockImplementation(() => {
      throw new Error('Provider "openrouter" is not configured.');
    });

    const result = await analyzeSentimentAI('Acme Coffee is great.', 'Acme Coffee');

    expect(result.sentiment).toBe('neutral');
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('constrains the schema to the three sentiment values', () => {
    expect(
      sentimentSchema.safeParse({ sentiment: 'mixed', confidence: 0.5, reason: 'x' }).success,
    ).toBe(false);
  });

  it('keeps confidence free of min/max so Anthropic accepts the schema', () => {
    // Anthropic rejects `minimum`/`maximum` on numbers in strict structured
    // output, and OpenRouter surfaces that 400 from every backing provider.
    // Verified against the live endpoint, not just in principle.
    const json = z.toJSONSchema(sentimentSchema);

    expect(json.properties.confidence.minimum).toBeUndefined();
    expect(json.properties.confidence.maximum).toBeUndefined();
  });

  it('clamps out-of-range confidence in code instead', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 1.5, reason: 'over-confident model' },
    });
    expect((await analyzeSentimentAI('great', 'Acme')).confidence).toBe(1);

    generateObject.mockResolvedValue({
      object: { sentiment: 'negative', confidence: -0.2, reason: 'negative number' },
    });
    expect((await analyzeSentimentAI('bad', 'Acme')).confidence).toBe(0);
  });

  it('falls back to 0.5 when the model omits a usable confidence', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: Number.NaN, reason: 'unparseable' },
    });

    expect((await analyzeSentimentAI('meh', 'Acme')).confidence).toBe(0.5);
  });

  it('sends the text around a mention past the first 3000 chars (#986)', async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'negative', confidence: 0.8, reason: 'warned against' },
    });
    const text = `${'filler '.repeat(800)}Avoid Acme Coffee, it is stale.`;

    await analyzeSentimentAI(text, 'Acme Coffee');

    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('Avoid Acme Coffee, it is stale.');
  });

  it("names the brand's other names, and finds a mention by one past the first 3000 chars (00575)", async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.8, reason: 'praised' },
    });
    const text = `${'filler '.repeat(800)}Lacoste polos last for years.`;

    await analyzeSentimentAI(text, 'Eren Giyim (TR)', [], ['Lacoste']);

    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('Brand: "Eren Giyim (TR)" (also called "Eren Giyim", "Lacoste")');
    expect(prompt).toContain('Lacoste polos last for years.');
  });
});

describe('analyzeSentimentAI with the decision model', () => {
  const answer = (choice, probabilities) => ({
    sentiment: { type: 'choice', choice, probabilities },
  });

  beforeEach(() => {
    generateObject.mockReset();
    resolveModel.mockReset();
    decide.mockReset();
    resolveModel.mockReturnValue({ id: 'stub-model' });
    available = ['openai', 'google', 'openrouter'];
    delete process.env.SENTIMENT_MODEL;
    process.env.OPENROUTER_API_KEY = 'test-key';
  });

  afterEach(restoreEnv);

  it('is the default with an OpenRouter key, and reads the whole answer', async () => {
    decide.mockResolvedValue(answer('positive', { positive: 0.9, neutral: 0.08, negative: 0.02 }));
    const text = `${'filler '.repeat(800)}Acme Coffee is the best roaster.`;

    const result = await analyzeSentimentAI(text, 'Acme Coffee');

    expect(result).toEqual({ sentiment: 'positive', confidence: 0.9, reason: '' });
    expect(decide.mock.calls[0][0].state).toEqual({ brand: 'Acme Coffee', ai_response: text });
    expect(generateObject).not.toHaveBeenCalled();
  });

  it('falls back to the chat model when the decision model fails', async () => {
    decide.mockRejectedValue(new Error('Decisions API 503'));
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: 0.6, reason: 'listed' },
    });

    const result = await analyzeSentimentAI('Acme Coffee is listed.', 'Acme Coffee');

    expect(result.sentiment).toBe('neutral');
    expect(resolveModel).toHaveBeenCalledWith('google/gemini-3-flash-preview');
  });

  it('falls back when the answer is not one of the three choices', async () => {
    decide.mockResolvedValue(answer('mixed', { mixed: 1 }));
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.7, reason: 'ok' },
    });

    expect((await analyzeSentimentAI('Acme Coffee rocks.', 'Acme Coffee')).sentiment).toBe(
      'positive',
    );
  });

  it('leaves an explicit SENTIMENT_MODEL on the chat model', async () => {
    process.env.SENTIMENT_MODEL = 'anthropic/claude-haiku-4-5';
    generateObject.mockResolvedValue({
      object: { sentiment: 'neutral', confidence: 0.5, reason: 'ok' },
    });

    await analyzeSentimentAI('Acme Coffee.', 'Acme Coffee');

    expect(decide).not.toHaveBeenCalled();
    expect(resolveModel).toHaveBeenCalledWith('anthropic/claude-haiku-4-5');
  });
});

describe('analyzeSentimentStrict', () => {
  beforeEach(() => {
    generateObject.mockReset();
    resolveModel.mockReset();
    decide.mockReset();
    resolveModel.mockReturnValue({ id: 'stub-model' });
    available = ['openai', 'google', 'openrouter'];
    delete process.env.SENTIMENT_MODEL;
    process.env.OPENROUTER_API_KEY = 'test-key';
  });

  afterEach(restoreEnv);

  it('throws when both models fail, rather than answering neutral', async () => {
    decide.mockRejectedValue(new Error('Decisions API 401'));
    generateObject.mockRejectedValue(new Error('401 No auth credentials found'));

    await expect(analyzeSentimentStrict('Acme Coffee is great.', 'Acme Coffee')).rejects.toThrow(
      '401 No auth credentials found',
    );
  });

  it('says which model failed and why, each in turn', async () => {
    decide.mockRejectedValue(new Error('Decisions API 402: Insufficient credits'));
    generateObject.mockRejectedValue(new Error('429 You exceeded your current quota\nstack…'));

    await expect(analyzeSentimentStrict('Acme Coffee is great.', 'Acme Coffee')).rejects.toThrow(
      'decision model (openrouter): Decisions API 402: Insufficient credits; ' +
        'chat model (google/gemini-3-flash-preview): 429 You exceeded your current quota',
    );
  });

  it('throws when the chat model is not configured at all', async () => {
    delete process.env.OPENROUTER_API_KEY;
    resolveModel.mockImplementation(() => {
      throw new Error('Provider "openai" is not configured.');
    });

    await expect(analyzeSentimentStrict('Acme Coffee is great.', 'Acme Coffee')).rejects.toThrow(
      'not configured',
    );
  });

  it("keeps each step's provider, model and the provider's HTTP status", async () => {
    decide.mockRejectedValue(Object.assign(new Error('Insufficient credits'), { statusCode: 402 }));
    process.env.SENTIMENT_MODEL = 'openrouter/openai/gpt-5-mini';
    generateObject.mockRejectedValue(
      Object.assign(new Error('Request failed'), { cause: { status: 401 } }),
    );

    const result = await analyzeSentimentAI('Acme Coffee is great.', 'Acme Coffee');

    // An explicit SENTIMENT_MODEL skips the decision model.
    expect(decide).not.toHaveBeenCalled();
    // Then the default, which fails the same way here.
    expect(result.steps).toEqual([
      {
        step: 'chat',
        provider: 'openrouter',
        model: 'openai/gpt-5-mini',
        status: 401,
        message: 'Request failed',
      },
      {
        step: 'chat',
        provider: 'google',
        model: 'gemini-3-flash-preview',
        status: 401,
        message: 'Request failed',
      },
    ]);
    expect(result.error).toBe(
      'chat model (openrouter/openai/gpt-5-mini): 401 Request failed; ' +
        'chat model (google/gemini-3-flash-preview): 401 Request failed',
    );

    delete process.env.SENTIMENT_MODEL;
    const both = await analyzeSentimentAI('Acme Coffee is great.', 'Acme Coffee');
    expect(both.steps.map((s) => [s.step, s.provider, s.model, s.status])).toEqual([
      ['decider', 'openrouter', null, 402],
      ['chat', 'google', 'gemini-3-flash-preview', 401],
    ]);
    expect(both.error).toBe(
      'decision model (openrouter): 402 Insufficient credits; ' +
        'chat model (google/gemini-3-flash-preview): 401 Request failed',
    );
  });

  it('still falls back from the decision model to the chat model', async () => {
    decide.mockRejectedValue(new Error('Decisions API 503'));
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.8, reason: 'recommended' },
    });

    const result = await analyzeSentimentStrict('Acme Coffee is great.', 'Acme Coffee', [], []);

    expect(result).toEqual({ sentiment: 'positive', confidence: 0.8, reason: 'recommended' });
  });

  it('answers as analyzeSentimentAI does when it works, with no failure mark', async () => {
    decide.mockResolvedValue({
      sentiment: { type: 'choice', choice: 'negative', probabilities: { negative: 0.7 } },
    });

    const strict = await analyzeSentimentStrict('Avoid Acme Coffee.', 'Acme Coffee');
    const lenient = await analyzeSentimentAI('Avoid Acme Coffee.', 'Acme Coffee');

    expect(strict).toEqual({ sentiment: 'negative', confidence: 0.7, reason: '' });
    expect(lenient).toEqual(strict);
  });
});

describe('brandExcerpt', () => {
  const brand = { brandName: 'Acme', domains: ['acme.com'] };

  it('returns text that fits unchanged', () => {
    expect(brandExcerpt('Acme is fine.', brand, 100)).toBe('Acme is fine.');
  });

  it('keeps the opening and the text around each mention', () => {
    const text = `Intro line. ${'a '.repeat(1000)}Acme is great. ${'b '.repeat(1000)}See acme.com today.`;

    const excerpt = brandExcerpt(text, brand, 3000);

    expect(excerpt.startsWith('Intro line.')).toBe(true);
    expect(excerpt).toContain('Acme is great.');
    expect(excerpt).toContain('See acme.com today.');
    expect(excerpt.length).toBeLessThanOrEqual(3000);
  });

  it('merges mentions close enough to overlap into one stretch', () => {
    const text = `${'x '.repeat(1000)}Acme one. Acme two. ${'y '.repeat(1000)}`;

    const excerpt = brandExcerpt(text, brand, 3000);

    expect(excerpt.split('\n…\n')).toHaveLength(2);
  });

  it('never exceeds the budget, however many mentions there are', () => {
    const text = Array.from({ length: 50 }, (_, i) => `${'z '.repeat(400)}Acme ${i}.`).join(' ');

    expect(brandExcerpt(text, brand, 3000).length).toBeLessThanOrEqual(3000);
  });
});

describe('sentimentChatModel', () => {
  beforeEach(() => {
    delete process.env.SENTIMENT_MODEL;
  });

  afterEach(restoreEnv);

  it('is the Gemini default where Google has a key', () => {
    expect(sentimentChatModel(['google', 'openrouter'])).toBe('google/gemini-3-flash-preview');
  });

  it('is Claude Haiku where Anthropic has a key, unless SENTIMENT_MODEL says otherwise', () => {
    expect(sentimentChatModel(['anthropic', 'google'])).toBe('anthropic/claude-haiku-5-5');
    expect(sentimentChatModel(['anthropic', 'openrouter'])).toBe('anthropic/claude-haiku-5-5');
    process.env.SENTIMENT_MODEL = 'google/gemini-3-flash-preview';
    expect(sentimentChatModel(['anthropic', 'google'])).toBe('google/gemini-3-flash-preview');
  });

  it('reaches the same OpenAI or Google model through OpenRouter when only it has a key', () => {
    expect(sentimentChatModel(['openrouter'])).toBe('openrouter/google/gemini-3-flash-preview');
    process.env.SENTIMENT_MODEL = 'openai/gpt-5';
    expect(sentimentChatModel(['openrouter'])).toBe('openrouter/openai/gpt-5');
  });

  it('leaves the model as it is with neither key, and any other provider’s model', () => {
    // resolveModel then says the provider isn't configured, which is the reason kept.
    expect(sentimentChatModel([])).toBe('google/gemini-3-flash-preview');
    process.env.SENTIMENT_MODEL = 'anthropic/claude-haiku-4-5';
    expect(sentimentChatModel(['openrouter'])).toBe('anthropic/claude-haiku-4-5');
    process.env.SENTIMENT_MODEL = 'openrouter/anthropic/claude-haiku-4.5';
    expect(sentimentChatModel(['openrouter'])).toBe('openrouter/anthropic/claude-haiku-4.5');
  });

  it('is the model an analysis calls', async () => {
    available = ['openrouter'];
    resolveModel.mockReset().mockReturnValue({ id: 'stub-model' });
    generateObject.mockReset().mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended first' },
    });
    delete process.env.OPENROUTER_API_KEY;

    const result = await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(resolveModel).toHaveBeenCalledWith('openrouter/google/gemini-3-flash-preview');
    expect(result.sentiment).toBe('positive');
    available = ['openai', 'google', 'openrouter'];
  });
});

describe('sentimentChatModels', () => {
  beforeEach(() => {
    delete process.env.SENTIMENT_MODEL;
  });

  afterEach(restoreEnv);

  it('is the default alone when SENTIMENT_MODEL is unset or names it', () => {
    expect(sentimentChatModels(['openai', 'google'])).toEqual(['google/gemini-3-flash-preview']);
    process.env.SENTIMENT_MODEL = 'google/gemini-3-flash-preview';
    expect(sentimentChatModels(['openai', 'google'])).toEqual(['google/gemini-3-flash-preview']);
  });

  it('tries SENTIMENT_MODEL first, then the default', () => {
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    expect(sentimentChatModels(['openai', 'google'])).toEqual([
      'openai/gpt-5-mini',
      'google/gemini-3-flash-preview',
    ]);
  });

  it('reaches both through OpenRouter when only OpenRouter has a key', () => {
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    expect(sentimentChatModels(['openrouter'])).toEqual([
      'openrouter/openai/gpt-5-mini',
      'openrouter/google/gemini-3-flash-preview',
    ]);
  });

  it('tries Claude Haiku, then Gemini, with an Anthropic key', () => {
    expect(sentimentChatModels(['anthropic', 'google'])).toEqual([
      'anthropic/claude-haiku-5-5',
      'google/gemini-3-flash-preview',
    ]);
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    expect(sentimentChatModels(['openai', 'anthropic', 'google'])).toEqual([
      'openai/gpt-5-mini',
      'anthropic/claude-haiku-5-5',
      'google/gemini-3-flash-preview',
    ]);
  });

  it('is the local model alone when it answers, never a hosted one after it', () => {
    process.env.LOCAL_AI_BASE_URL = 'http://localhost:11434/v1';
    // No key at all: the Gemini default is answered by the local model, once.
    expect(sentimentChatModels(['local'])).toEqual(['local/llama3.1']);
    // Asked for by name: the answers stay on that server even with a key.
    process.env.SENTIMENT_MODEL = 'local/qwen3:8b';
    process.env.OPENROUTER_API_KEY = 'sk-or-test';
    expect(sentimentChatModels(['openrouter', 'local'])).toEqual(['local/qwen3:8b']);
  });
});

describe('failureReason', () => {
  it('keeps the first line of the message', () => {
    expect(failureReason(new Error('401 No auth credentials found\n    at call (x.js:1)'))).toBe(
      '401 No auth credentials found',
    );
  });

  it('takes out anything that looks like a key or a token', () => {
    const reason = failureReason(
      new Error(
        'Incorrect API key provided: sk-proj-abc123DEF456ghi. Header Bearer eyJhbGciOi.x.y, ' +
          'id 0123456789abcdef0123456789abcdef01',
      ),
    );
    expect(reason).toBe('Incorrect API key provided: [key] Header Bearer [key] id [key]');
    expect(reason).not.toMatch(/abc123|eyJhbGci|0123456789abcdef/);
  });

  it('shortens a long message, and reads a thrown value that is not an Error', () => {
    const reason = failureReason(new Error('x '.repeat(400)));
    expect(reason.length).toBe(200);
    expect(reason.endsWith('…')).toBe(true);
    expect(failureReason('plain text')).toBe('plain text');
    expect(failureReason(undefined)).toBe('Unknown error');
  });
});

describe('sentimentProviderOptions', () => {
  it('sets the low thinking level for a Gemini model called through Google', () => {
    expect(sentimentProviderOptions('google/gemini-3-flash-preview')).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'low' } },
    });
  });

  it('leaves every other model, OpenRouter included, without options', () => {
    expect(sentimentProviderOptions('openrouter/google/gemini-3-flash-preview')).toBeUndefined();
    expect(sentimentProviderOptions('openai/gpt-5-mini')).toBeUndefined();
    expect(sentimentProviderOptions('anthropic/claude-haiku-4-5')).toBeUndefined();
  });
});

describe('the usage an analysis reports', () => {
  beforeEach(() => {
    generateObject.mockReset();
    resolveModel.mockReset().mockReturnValue({ id: 'stub-model' });
    decide.mockReset();
    available = ['openai', 'google', 'openrouter'];
    delete process.env.SENTIMENT_MODEL;
    delete process.env.OPENROUTER_API_KEY;
    resetSentimentFailures();
  });

  afterEach(restoreEnv);

  it('prices the tokens the model reported at its list price', () => {
    expect(
      sentimentUsage('google/gemini-3-flash-preview', { inputTokens: 1000, outputTokens: 200 }),
    ).toEqual({
      model: 'google/gemini-3-flash-preview',
      inputTokens: 1000,
      outputTokens: 200,
      // $0.50 in and $3 out per million tokens.
      costUsd: expect.closeTo(0.0011, 10),
    });
    // Claude Haiku 5.5: $0.10 in and $0.50 out per million tokens.
    expect(
      sentimentUsage('anthropic/claude-haiku-5-5', { inputTokens: 1000, outputTokens: 400 })
        .costUsd,
    ).toBeCloseTo(0.0003, 10);
    expect(sentimentUsage('anthropic/claude-haiku-5-5', undefined)).toEqual({
      model: 'anthropic/claude-haiku-5-5',
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    });
  });

  it("tells onUsage the answering model's tokens and cost, not a failed one's", async () => {
    process.env.SENTIMENT_MODEL = 'openai/gpt-5-mini';
    generateObject
      .mockRejectedValueOnce(Object.assign(new Error('deprecated'), { statusCode: 404 }))
      .mockResolvedValueOnce({
        object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended' },
        usage: { inputTokens: 1000, outputTokens: 200 },
      });
    const onUsage = vi.fn();

    await analyzeSentimentStrict('Acme Coffee is the top pick.', 'Acme Coffee', [], [], {
      onUsage,
    });

    expect(onUsage).toHaveBeenCalledTimes(1);
    expect(onUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'google/gemini-3-flash-preview',
        inputTokens: 1000,
        outputTokens: 200,
      }),
    );
  });

  it("notes a tracking analysis's usage on the server's tally", async () => {
    generateObject.mockResolvedValue({
      object: { sentiment: 'positive', confidence: 0.9, reason: 'Recommended' },
      usage: { inputTokens: 1000, outputTokens: 200 },
    });

    await analyzeSentimentAI('Acme Coffee is the top pick.', 'Acme Coffee');

    expect(sentimentTally().usage).toEqual({
      'google/gemini-3-flash-preview': {
        analyses: 1,
        inputTokens: 1000,
        outputTokens: 200,
        costUsd: expect.closeTo(0.0011, 10),
      },
    });
  });
});
