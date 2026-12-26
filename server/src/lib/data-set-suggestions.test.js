import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Suggestions from an Ansvisor Prompt Data Set (00741): the industry's
 * published set, its prompts ranked by the brand's words, and the model
 * choosing among them, never writing one.
 */

const db = vi.hoisted(() => ({ sets: [], prompts: [] }));
vi.mock('../config/supabase.js', () => {
  const query = (rows) => {
    const filters = [];
    const q = {
      select: () => q,
      order: () => q,
      eq: (column, value) => {
        filters.push((row) => row[column] === undefined || row[column] === value);
        return q;
      },
      limit: async () => ({ data: rows(), error: null }),
      range: async (from, to) => ({
        data: rows()
          .filter((row) => filters.every((f) => f(row)))
          .slice(from, to + 1),
        error: null,
      }),
    };
    return q;
  };
  return {
    default: {
      from: (table) => query(() => (table === 'prompt_data_sets' ? db.sets : db.prompts)),
    },
  };
});
const generateObject = vi.hoisted(() => vi.fn());
vi.mock('ai', () => ({ generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./retry.js', () => ({ withRetry: (fn) => fn() }));

const { chooseFromDataSet, dataSetIndustries, dataSetSourceData, rankForBrand, takeByStage } =
  await import('./data-set-suggestions.js');

const prompt = (text, stage, volume, keyword = text) => ({
  id: text,
  set_id: 'fashion',
  text,
  stage,
  topic: 'topic',
  keywords: [{ text: keyword, volume }],
  volume,
});
const SHOES = prompt('Which running shoes last longest?', 'compare', 1000);
const DRESS = prompt('Which wedding dress suits a beach?', 'compare', 90000);
const KNEES = prompt('How do I run without hurting my knees?', 'learn', 500, 'running shoes knees');
const ctx = {
  brand: { name: 'Acme', description: 'Running shoes for beginners' },
  existingTopicNames: [],
  existingPromptTexts: [],
};
const choose = (extra = {}) =>
  chooseFromDataSet({
    ctx,
    industry: 'Fashion & Apparel',
    language: 'en',
    count: 25,
    takenTexts: [],
    log: { warn: vi.fn() },
    ...extra,
  });

beforeEach(() => {
  db.sets = [
    { id: 'fashion', industry: 'Fashion & Apparel', language: 'en', prompts: 3 },
    { id: 'fashion-de', industry: 'Fashion & Apparel', language: 'de', prompts: 9 },
  ];
  db.prompts = [DRESS, SHOES, KNEES];
  generateObject.mockReset().mockResolvedValue({
    object: {
      prompts: [
        { key: 'P1', topic: 'Knees' },
        { key: 'P2', topic: 'Running shoes' },
      ],
    },
  });
});

describe('rankForBrand', () => {
  it("puts the brand's own subjects first, however searched the others are", () => {
    const ranked = rankForBrand([DRESS, SHOES], {
      words: new Set(['run', 'running', 'shoe']),
      taken: new Set(),
      limit: 10,
    });
    expect(ranked).toEqual([SHOES, DRESS]);
  });

  it('takes the stages in turn', () => {
    const ranked = rankForBrand([DRESS, SHOES, KNEES], {
      words: new Set(),
      taken: new Set(),
      limit: 2,
    });
    expect(ranked.map((p) => p.stage)).toEqual(['learn', 'compare']);
  });
});

describe('takeByStage', () => {
  it('gives a mixed list an equal share of each stage', () => {
    const chosen = [DRESS, SHOES, KNEES].map((p) => ({ prompt: p }));
    expect(takeByStage(chosen, 2).map((c) => c.prompt)).toEqual([KNEES, DRESS]);
  });
});

describe('dataSetIndustries', () => {
  it("counts one set an industry: the brand's language, else English", async () => {
    expect(await dataSetIndustries('de')).toEqual([{ industry: 'Fashion & Apparel', prompts: 9 }]);
    expect(await dataSetIndustries('tr')).toEqual([{ industry: 'Fashion & Apparel', prompts: 3 }]);
  });
});

describe('chooseFromDataSet', () => {
  it("brings in the chosen prompts as the set has them, with the brand's topics", async () => {
    const chosen = await choose();
    expect(chosen.map((c) => [c.text, c.topic])).toEqual([
      [KNEES.text, 'Knees'],
      [SHOES.text, 'Running shoes'],
    ]);
    expect(dataSetSourceData(chosen[1].prompt, 'Fashion & Apparel')).toEqual({
      dataSetIndustry: 'Fashion & Apparel',
      keywords: [{ text: SHOES.text, volume: 1000 }],
      searches: 1000,
    });
  });

  it('translates a set in another language, and only then takes the text', async () => {
    generateObject.mockResolvedValue({
      object: {
        prompts: [{ key: 'P1', topic: 'Diz', text: 'Dizlerime zarar vermeden nasıl koşarım?' }],
      },
    });
    const [first] = await choose({ language: 'tr' });
    expect(first.text).toBe('Dizlerime zarar vermeden nasıl koşarım?');
    expect(generateObject.mock.calls[0][0].system).toContain('Turkish');
  });

  it('never brings back a prompt the brand has, or one the model made up', async () => {
    generateObject.mockResolvedValue({
      object: {
        prompts: [
          { key: 'P99', topic: 'x' },
          { key: 'P1', topic: 'x' },
        ],
      },
    });
    const chosen = await choose({ takenTexts: [KNEES.text] });
    expect(chosen.map((c) => c.text)).toEqual([SHOES.text]);
  });

  it('is empty, with no model called, for an industry without a set', async () => {
    expect(await choose({ industry: 'Education' })).toEqual([]);
    expect(generateObject).not.toHaveBeenCalled();
  });
});
