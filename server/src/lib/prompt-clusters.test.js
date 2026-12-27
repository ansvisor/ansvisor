import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const generateObject = vi.fn();
const resolveModel = vi.fn();
/** The providers with a key, as getAvailableProviders answers. */
let available = ['google'];

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));
// The real schema helpers: Claude's structured output builds its schema with them.
vi.mock('ai', async (importOriginal) => ({
  ...(await importOriginal()),
  generateObject: (...args) => generateObject(...args),
}));
vi.mock('./ai-provider.js', () => ({
  DEFAULT_MODEL: 'google/gemini-3-flash-preview',
  getAvailableProviders: () => available,
  resolveModel: (...args) => resolveModel(...args),
}));

const {
  MAX_QUERIES_PER_CLUSTER,
  clusterModelIds,
  clusterQueries,
  clusterScope,
  judgeQueries,
  keepClusterIds,
  normalizeClusters,
  scopeFingerprint,
} = await import('./prompt-clusters.js');

const prompts = ['a', 'b', 'c', 'd'].map((id) => ({ id, text: `prompt ${id}` }));

describe('scopeFingerprint', () => {
  it('ignores order but not text', () => {
    const same = scopeFingerprint([...prompts].reverse());
    expect(scopeFingerprint(prompts)).toBe(same);
    const edited = prompts.map((p) => (p.id === 'b' ? { ...p, text: 'reworded' } : p));
    expect(scopeFingerprint(edited)).not.toBe(same);
  });
});

describe('normalizeClusters', () => {
  it('puts every prompt in exactly one cluster', () => {
    const rows = normalizeClusters(prompts, [
      { label: 'one', primaryIntent: 'x', secondaryIntents: ['y'], promptIndexes: [0, 1, 1, 9] },
      { label: 'two', primaryIntent: 'z', promptIndexes: [1, 2] },
      { label: 'empty', primaryIntent: 'e', promptIndexes: [7] },
    ]);
    expect(rows.map((r) => [r.label, r.prompt_ids])).toEqual([
      ['one', ['a', 'b']],
      ['two', ['c']],
      // Left out by the model, so it stands alone instead of disappearing.
      ['prompt d', ['d']],
    ]);
    expect(rows[1].secondary_intents).toEqual([]);
  });
});

describe('keepClusterIds', () => {
  it('reuses the id of the old cluster a new one mostly continues', () => {
    const next = [
      { prompt_ids: ['a', 'b', 'c'] },
      { prompt_ids: ['d'] },
      { prompt_ids: ['e', 'f'] },
    ];
    const previous = [
      { id: 'old-1', prompt_ids: ['a', 'b'] },
      { id: 'old-2', prompt_ids: ['d', 'e', 'f', 'g'] },
    ];
    // a,b,c vs a,b: 2/3 keeps old-1. e,f vs d,e,f,g: 2/4 keeps old-2, and wins
    // over d (1/4, below the bar).
    expect(keepClusterIds(next, previous).map((c) => c.id)).toEqual(['old-1', null, 'old-2']);
  });

  it('gives an old id to one new cluster only', () => {
    const next = [{ prompt_ids: ['a', 'b'] }, { prompt_ids: ['a', 'b', 'c'] }];
    const previous = [{ id: 'old', prompt_ids: ['a', 'b'] }];
    expect(keepClusterIds(next, previous).map((c) => c.id)).toEqual(['old', null]);
  });
});

describe('clusterQueries', () => {
  it('sums a query across member prompts and ranks by searches', () => {
    const clusterOf = new Map([
      ['p1', 'c1'],
      ['p2', 'c1'],
      ['p3', 'c2'],
    ]);
    const out = clusterQueries(
      [
        ['p1', 'ai visibility tracking', 3],
        ['p2', 'ai visibility tracking', 2],
        ['p2', 'chatgpt pricing', 4],
        ['p3', 'ai visibility tracking', 2],
        ['p9', 'unclustered prompt', 9],
      ],
      clusterOf,
    );
    expect(out.get('c1')).toEqual([
      { query: 'ai visibility tracking', times: 5 },
      { query: 'chatgpt pricing', times: 4 },
    ]);
    expect(out.get('c2')).toEqual([{ query: 'ai visibility tracking', times: 2 }]);
    expect(out.size).toBe(2);
  });

  it('keeps only the most searched queries per cluster', () => {
    const rows = Array.from({ length: MAX_QUERIES_PER_CLUSTER + 5 }, (_, i) => [
      'p1',
      `q${i}`,
      i + 1,
    ]);
    const out = clusterQueries(rows, new Map([['p1', 'c1']])).get('c1');
    expect(out).toHaveLength(MAX_QUERIES_PER_CLUSTER);
    expect(out[0].times).toBe(MAX_QUERIES_PER_CLUSTER + 5);
  });
});

describe('the clustering model', () => {
  const brand = { name: 'Acme', industry: 'Coffee', language: 'en' };

  beforeEach(() => {
    generateObject.mockReset();
    resolveModel.mockReset().mockImplementation((id) => ({ id }));
    available = ['google'];
    vi.stubEnv('PROMPT_CLUSTER_MODEL', '');
    vi.stubEnv('DEFAULT_SUGGESTION_MODEL', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is Claude Haiku with an Anthropic key, then the default', () => {
    expect(clusterModelIds(['google'])).toEqual(['google/gemini-3-flash-preview']);
    expect(clusterModelIds(['anthropic', 'google'])).toEqual([
      'anthropic/claude-haiku-5-5',
      'google/gemini-3-flash-preview',
    ]);
    vi.stubEnv('PROMPT_CLUSTER_MODEL', 'openai/gpt-6-luna');
    expect(clusterModelIds(['anthropic', 'google'])).toEqual([
      'openai/gpt-6-luna',
      'google/gemini-3-flash-preview',
    ]);
  });

  it('is the local model, once, on a server with only that', () => {
    vi.stubEnv('LOCAL_AI_BASE_URL', 'http://localhost:11434/v1');
    expect(clusterModelIds(['local'])).toEqual(['local/llama3.1']);
    vi.stubEnv('DEFAULT_SUGGESTION_MODEL', 'local/qwen3:8b');
    expect(clusterModelIds(['local'])).toEqual(['local/qwen3:8b']);
  });

  it("groups a topic's prompts on Claude Haiku with Claude's settings", async () => {
    available = ['anthropic', 'google'];
    generateObject.mockResolvedValue({
      object: {
        clusters: [
          { label: 'one', primaryIntent: 'x', secondaryIntents: [], promptIndexes: [0, 1] },
        ],
      },
    });

    const rows = await clusterScope(brand, 'Office coffee', prompts.slice(0, 2));

    expect(resolveModel.mock.calls).toEqual([['anthropic/claude-haiku-5-5']]);
    const call = generateObject.mock.calls[0][0];
    expect(call.providerOptions).toEqual({ anthropic: { structuredOutputMode: 'outputFormat' } });
    expect(call.maxOutputTokens).toBe(16000);
    expect(rows.map((r) => r.prompt_ids)).toEqual([['a', 'b']]);
  });

  it('judges queries on the default model when Claude Haiku fails', async () => {
    available = ['anthropic', 'google'];
    generateObject
      .mockRejectedValueOnce(Object.assign(new Error('Overloaded'), { statusCode: 529 }))
      .mockResolvedValueOnce({
        object: { decisions: [{ index: 0, included: true, reason: 'Same need' }] },
      });

    const decisions = await judgeQueries(
      { ...brand, description: 'Office coffee.' },
      { label: 'one', primary_intent: 'x' },
      ['prompt a'],
      ['best office coffee'],
    );

    expect(resolveModel.mock.calls).toEqual([
      ['anthropic/claude-haiku-5-5'],
      ['google/gemini-3-flash-preview'],
    ]);
    // The default gets the schema as it is, without Claude's settings.
    expect(generateObject.mock.calls[1][0]).not.toHaveProperty('providerOptions');
    expect(generateObject.mock.calls[1][0]).not.toHaveProperty('maxOutputTokens');
    expect(decisions.get('best office coffee')).toMatchObject({ included: true });
  });
});
