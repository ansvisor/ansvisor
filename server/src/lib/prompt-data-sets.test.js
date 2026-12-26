import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Prompt data sets (00740): a staff keyword list cleaned as Google Ads takes
 * it, its worldwide volumes read once, grouped with no model, and written
 * into a draft whose prompts each say the searches behind them.
 */

const db = vi.hoisted(() => ({ inserted: [], updates: [], busy: [], started: [] }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      select: () => ({
        eq: () => ({ gte: () => ({ limit: async () => ({ data: db.busy, error: null }) }) }),
      }),
      insert: (rows) => {
        if (table === 'prompt_data_set_prompts') {
          db.inserted.push(...rows);
          return Promise.resolve({ error: null });
        }
        db.started.push(rows);
        return { select: () => ({ single: async () => ({ data: { id: 'set-1' }, error: null }) }) };
      },
      update: (fields) => {
        db.updates.push(fields);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));
const generateObject = vi.hoisted(() => vi.fn());
vi.mock('ai', () => ({ generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./retry.js', () => ({ withRetry: (fn) => fn() }));
const volumes = vi.hoisted(() => ({ read: vi.fn(), on: true }));
vi.mock('./dataforseo.js', () => ({
  getSearchVolumes: volumes.read,
  isDataForSeoConfigured: () => volumes.on,
}));

const { cleanKeywords, dataSetRows, searchesBehind, startDataSet, writeDataSet } =
  await import('./prompt-data-sets.js');

const LIST = [
  'running shoes',
  'trail running shoes',
  'running shoes for women',
  'cheap running shoes',
];

beforeEach(() => {
  Object.assign(db, { inserted: [], updates: [], busy: [], started: [] });
  volumes.on = true;
  volumes.read
    .mockReset()
    .mockImplementation(async (list) => Object.fromEntries(list.map((k) => [k, { volume: 1000 }])));
  generateObject.mockReset().mockResolvedValue({
    object: {
      groups: [
        {
          group: 'G1',
          prompts: [
            {
              text: 'Which running shoes are best for beginners?',
              stage: 'compare',
              keywords: ['running shoes', 'trail running shoes'],
            },
            {
              text: 'A prompt that names no keyword of ours?',
              stage: 'learn',
              keywords: ['boots'],
            },
          ],
        },
      ],
    },
  });
});

describe('cleanKeywords', () => {
  it('takes out what Google Ads refuses, and repeats', () => {
    expect(
      cleanKeywords(['  Running   Shoes!', 'running shoes', "men's boots?", 'x', 'a '.repeat(12)]),
    ).toEqual(['running shoes', "men's boots"]);
    expect(cleanKeywords(['a'.repeat(81), 'ayakkabı', '靴 通販'])).toEqual(['ayakkabı', '靴 通販']);
  });
});

describe('searchesBehind', () => {
  it('counts wordings of one search once', () => {
    expect(
      searchesBehind([
        { text: 'running shoes', volume: 1000 },
        { text: 'shoes running', volume: 1000 },
        { text: 'trail shoes', volume: 300 },
        { text: 'odd one', volume: null },
      ]),
    ).toBe(1300);
    expect(searchesBehind([{ text: 'odd one', volume: null }])).toBeNull();
  });
});

describe('dataSetRows', () => {
  const groups = [
    { label: 'shoes', stage: null, keywords: [{ text: 'running shoes', volume: 1000 }] },
  ];
  const prompt = (extra) => ({
    text: 'Which running shoes last longest?',
    stage: 'compare',
    keywords: ['running shoes'],
    ...extra,
  });
  const rows = (prompts, seen = new Set()) =>
    dataSetRows({ answer: { groups: [{ group: 'G1', prompts }] }, groups, setId: 's', seen });

  it('keeps a prompt with the keywords and searches behind it', () => {
    expect(rows([prompt()])).toEqual([
      {
        set_id: 's',
        text: 'Which running shoes last longest?',
        stage: 'compare',
        topic: 'shoes',
        keywords: [{ text: 'running shoes', volume: 1000 }],
        volume: 1000,
      },
    ]);
  });

  it('leaves out a repeat, and one that covers no keyword', () => {
    expect(rows([prompt(), prompt()])).toHaveLength(1);
    expect(rows([prompt({ keywords: [] })])).toEqual([]);
    expect(rows([prompt({ stage: 'buy' })])).toEqual([]);
  });
});

describe('writeDataSet', () => {
  const write = () =>
    writeDataSet('set-1', { industry: 'Fashion & Apparel', language: 'en', keywords: LIST });

  it('ends as a draft, with worldwide volumes', async () => {
    await write();
    expect(volumes.read).toHaveBeenCalledExactlyOnceWith(LIST);
    expect(db.inserted).toHaveLength(1);
    expect(db.updates[0]).toMatchObject({ with_volume: 4 });
    expect(db.updates.at(-1)).toMatchObject({ status: 'draft', prompts: 1 });
  });

  it('writes without volumes when the server has no DataForSEO', async () => {
    volumes.on = false;
    await write();
    expect(volumes.read).not.toHaveBeenCalled();
    expect(db.inserted[0].volume).toBeNull();
  });

  it('fails the set when nothing could be written', async () => {
    generateObject.mockRejectedValue(new Error('down'));
    await write();
    expect(db.updates.at(-1)).toMatchObject({ status: 'failed' });
  });
});

describe('startDataSet', () => {
  it('starts nothing while another set is being written', async () => {
    db.busy = [{ id: 'other' }];
    expect(
      await startDataSet({ industry: 'Education', language: 'en', keywords: LIST }),
    ).toBeNull();
    expect(db.started).toEqual([]);
  });
});
