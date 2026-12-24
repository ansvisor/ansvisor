/**
 * One analysis for every brand an answer names (sentiment.js
 * analyzeAnswerSentimentStrict / analyzeAnswerSentimentAI): one model call,
 * whatever the number of competitors.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const generateObject = vi.fn();
const resolveModel = vi.fn();
const decide = vi.fn();

vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal()),
  generateObject: (...args) => generateObject(...args),
}));
vi.mock('./ai-provider.js', () => ({
  resolveModel: (...args) => resolveModel(...args),
  getAvailableProviders: () => ['google'],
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

const { analyzeAnswerSentimentAI, analyzeAnswerSentimentStrict, MAX_RIVALS_PER_ANALYSIS } =
  await import('./sentiment.js');

const BRAND = { brandName: 'Acme', domains: ['acme.com'], aliases: [] };
const RIVALS = [
  { id: 'c1', name: 'Globex', domain: 'globex.com' },
  { id: 'c2', name: 'Initech', domain: '' },
];
const TEXT = 'Acme is the best choice. Globex is fine. Initech had outages.';

const saved = {
  SENTIMENT_MODEL: process.env.SENTIMENT_MODEL,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
};

beforeEach(() => {
  generateObject.mockReset();
  resolveModel.mockReset().mockReturnValue({});
  decide.mockReset();
  delete process.env.SENTIMENT_MODEL;
  delete process.env.OPENROUTER_API_KEY;
});
afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('analyzeAnswerSentimentStrict with a chat model', () => {
  it('reads the brand and every competitor in one call, by key', async () => {
    generateObject.mockResolvedValue({
      object: {
        brands: [
          { key: 'brand', sentiment: 'positive', confidence: 0.9, reason: 'Recommended first.' },
          { key: 'r1', sentiment: 'neutral', confidence: 0.7, reason: 'Listed.' },
          { key: 'r2', sentiment: 'negative', confidence: 1.4, reason: ' Outages. ' },
        ],
      },
      usage: { inputTokens: 100, outputTokens: 20 },
    });

    const read = await analyzeAnswerSentimentStrict(TEXT, BRAND, {
      analyseBrand: true,
      rivals: RIVALS,
    });

    expect(generateObject).toHaveBeenCalledTimes(1);
    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain('- brand: "Acme"');
    expect(prompt).toContain('- r1: "Globex"');
    expect(prompt).toContain('- r2: "Initech"');
    expect(read.brand).toEqual({
      sentiment: 'positive',
      confidence: 0.9,
      reason: 'Recommended first.',
    });
    expect(read.rivals.get('c1')).toMatchObject({ sentiment: 'neutral', reason: 'Listed.' });
    expect(read.rivals.get('c2')).toEqual({
      sentiment: 'negative',
      confidence: 1,
      reason: 'Outages.',
    });
  });

  it('reads competitors alone when the brand isn’t asked, and leaves out one the model skipped', async () => {
    generateObject.mockResolvedValue({
      object: { brands: [{ key: 'r2', sentiment: 'negative', confidence: 0.8, reason: 'x' }] },
      usage: {},
    });
    const read = await analyzeAnswerSentimentStrict(TEXT, BRAND, {
      analyseBrand: false,
      rivals: RIVALS,
    });
    expect(generateObject.mock.calls[0][0].prompt).not.toContain('- brand:');
    expect(read.brand).toBeNull();
    expect([...read.rivals.keys()]).toEqual(['c2']);
  });

  it('tries the next model when the brand’s verdict is missing', async () => {
    generateObject.mockResolvedValue({ object: { brands: [] }, usage: {} });
    await expect(
      analyzeAnswerSentimentStrict(TEXT, BRAND, { analyseBrand: true, rivals: RIVALS }),
    ).rejects.toThrow(/no verdict for the brand/);
  });

  it('reads at most MAX_RIVALS_PER_ANALYSIS competitors', async () => {
    generateObject.mockResolvedValue({
      object: { brands: [{ key: 'brand', sentiment: 'neutral', confidence: 1, reason: '' }] },
      usage: {},
    });
    const many = Array.from({ length: MAX_RIVALS_PER_ANALYSIS + 5 }, (_, i) => ({
      id: `c${i}`,
      name: `Rival${i}`,
    }));
    await analyzeAnswerSentimentStrict(TEXT, BRAND, { analyseBrand: true, rivals: many });
    const { prompt } = generateObject.mock.calls[0][0];
    expect(prompt).toContain(`- r${MAX_RIVALS_PER_ANALYSIS}: `);
    expect(prompt).not.toContain(`- r${MAX_RIVALS_PER_ANALYSIS + 1}: `);
  });
});

describe('analyzeAnswerSentimentStrict with the decision model', () => {
  it('asks one question per brand in one call', async () => {
    process.env.OPENROUTER_API_KEY = 'test';
    decide.mockResolvedValue({
      sentiment: { choice: 'positive', probabilities: { positive: 0.8 } },
      rival_r1: { choice: 'negative', probabilities: { negative: 0.6 } },
      rival_r2: { choice: 'nonsense' },
    });
    const read = await analyzeAnswerSentimentStrict(TEXT, BRAND, {
      analyseBrand: true,
      rivals: RIVALS,
    });
    expect(decide).toHaveBeenCalledTimes(1);
    expect(Object.keys(decide.mock.calls[0][0].questions)).toEqual([
      'sentiment',
      'rival_r1',
      'rival_r2',
    ]);
    expect(generateObject).not.toHaveBeenCalled();
    expect(read.brand).toMatchObject({ sentiment: 'positive', confidence: 0.8 });
    expect(read.rivals.get('c1')).toMatchObject({ sentiment: 'negative' });
    expect(read.rivals.has('c2')).toBe(false);
  });
});

describe('analyzeAnswerSentimentAI', () => {
  it('never throws: the brand is saved neutral and failed, no competitor gets a verdict', async () => {
    generateObject.mockRejectedValue(new Error('boom'));
    const read = await analyzeAnswerSentimentAI(TEXT, BRAND, {
      analyseBrand: true,
      rivals: RIVALS,
    });
    expect(read.failed).toBe(true);
    expect(read.brand).toMatchObject({ sentiment: 'neutral', failed: true });
    expect(read.rivals.size).toBe(0);
  });

  it('gives no brand result when only competitors were asked', async () => {
    generateObject.mockRejectedValue(new Error('boom'));
    const read = await analyzeAnswerSentimentAI(TEXT, BRAND, {
      analyseBrand: false,
      rivals: RIVALS,
    });
    expect(read.brand).toBeNull();
    expect(read.failed).toBe(true);
  });
});
