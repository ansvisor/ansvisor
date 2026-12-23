import { describe, expect, it, vi } from 'vitest';

/**
 * A keyword import's writing (#3645, lib/keyword-import-job.js): the call's
 * request and the answer turned into suggestion rows, with repeats left out
 * and each group's topic chosen.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { batchRequest, batchSchema, batchSystem, rowsFromAnswer, KEYWORD_IMPORT_SOURCE } =
  await import('./keyword-import-job.js');

const group = (key, label, extra = {}) => ({
  id: `id-${key}`,
  key,
  label,
  topic_id: null,
  topic_name: null,
  keywords: [
    { text: `${label} one`, volume: 300 },
    { text: `${label} two`, volume: 100 },
  ],
  ...extra,
});

describe('batchRequest', () => {
  it('names each group with its id, its topic and its most searched keywords, quoted', () => {
    const text = batchRequest({
      brand: { name: 'Acme', description: 'Outdoor gear' },
      groups: [group('a', 'Tents', { topic_name: 'Camping' }), group('b', 'Boots "x"')],
    });
    expect(text).toContain('G1: "Tents"');
    expect(text).toContain('brand\'s topic: "Camping"');
    expect(text).toContain('G2: "Boots \\"x\\""');
    expect(text).toContain('"Tents one", "Tents two"');
  });
});

describe('batchSystem', () => {
  it('names the language, the count and keeps the brand out', () => {
    const text = batchSystem({
      langName: 'Turkish',
      brandName: 'Acme',
      promptsPerGroup: 3,
      stage: null,
    });
    expect(text).toContain('write 3 prompts');
    expect(text).toContain('Do NOT use the brand name "Acme"');
    expect(text).toContain('MUST be written in Turkish');
  });
});

describe('batchSchema', () => {
  it('takes a few more prompts than asked, not many more', () => {
    const schema = batchSchema(3);
    const prompts = (n) =>
      Array.from({ length: n }, (_, i) => ({ text: `q${i}`, stage: 'learn', keywords: [] }));
    expect(
      schema.safeParse({ groups: [{ group: 'G1', topic: 't', prompts: prompts(5) }] }).success,
    ).toBe(true);
    expect(
      schema.safeParse({ groups: [{ group: 'G1', topic: 't', prompts: prompts(6) }] }).success,
    ).toBe(false);
  });
});

describe('rowsFromAnswer', () => {
  const topicsByKey = new Map([['camping', { id: 'topic-camping', name: 'Camping' }]]);

  it('writes rows with the matched topic, the stage and the keywords each covers', () => {
    const groups = [group('a', 'Tents', { topic_id: 'topic-tents', topic_name: 'Tents' })];
    const { rows, written } = rowsFromAnswer({
      answer: {
        groups: [
          {
            group: 'G1',
            topic: 'Something else',
            prompts: [
              {
                text: '  Which   tent is best for two? ',
                stage: 'choose',
                keywords: ['tents one', 'nope'],
              },
            ],
          },
        ],
      },
      groups,
      brandId: 'b1',
      importId: 'imp1',
      topicsByKey,
      seen: new Set(),
    });
    expect(rows).toEqual([
      expect.objectContaining({
        brand_id: 'b1',
        suggested_text: 'Which tent is best for two?',
        topic_id: 'topic-tents',
        topic_name: 'Tents',
        funnel_stage: 'choose',
        est_volume: 300,
        source: KEYWORD_IMPORT_SOURCE,
        keyword_import_id: 'imp1',
        source_data: { group: 'a', groupLabel: 'Tents', keywords: ['Tents one'], coversMore: 0 },
      }),
    ]);
    expect(written.get('a')).toBe(1);
  });

  it("uses the brand's topic the model names, else the model's name as a new topic", () => {
    const { rows } = rowsFromAnswer({
      answer: {
        groups: [
          {
            group: 'G1',
            topic: 'camping',
            prompts: [{ text: 'How do I pick a camping spot?', stage: 'learn', keywords: [] }],
          },
          {
            group: 'G2',
            topic: 'Trail Shoes',
            prompts: [{ text: 'Are trail shoes good for hiking?', stage: 'learn', keywords: [] }],
          },
        ],
      },
      groups: [group('a', 'Spots'), group('b', 'Shoes')],
      brandId: 'b1',
      importId: 'imp1',
      topicsByKey,
      seen: new Set(),
    });
    expect(rows.map((r) => [r.topic_id, r.topic_name])).toEqual([
      ['topic-camping', 'Camping'],
      [null, 'Trail Shoes'],
    ]);
  });

  it('leaves out a prompt repeating a tracked or waiting one, or one before it, and counts it', () => {
    const seen = new Set(['which tent is best']);
    const { rows, repeats } = rowsFromAnswer({
      answer: {
        groups: [
          {
            group: 'G1',
            topic: 't',
            prompts: [
              { text: 'Which tent is best?', stage: 'choose', keywords: [] },
              { text: 'How heavy is a tent?', stage: 'learn', keywords: [] },
              { text: 'how heavy is a tent', stage: 'learn', keywords: [] },
            ],
          },
        ],
      },
      groups: [group('a', 'Tents')],
      brandId: 'b1',
      importId: 'imp1',
      topicsByKey,
      seen,
    });
    expect(rows.map((r) => r.suggested_text)).toEqual(['How heavy is a tent?']);
    expect(repeats).toBe(2);
  });

  it('ignores a group id it was not given, and a group answered twice', () => {
    const { rows, written } = rowsFromAnswer({
      answer: {
        groups: [
          {
            group: 'G9',
            topic: 't',
            prompts: [{ text: 'Stray question here?', stage: 'learn', keywords: [] }],
          },
          {
            group: 'G1',
            topic: 't',
            prompts: [{ text: 'First answer here?', stage: 'learn', keywords: [] }],
          },
          {
            group: 'G1',
            topic: 't',
            prompts: [{ text: 'Second answer here?', stage: 'learn', keywords: [] }],
          },
        ],
      },
      groups: [group('a', 'Tents')],
      brandId: 'b1',
      importId: 'imp1',
      topicsByKey,
      seen: new Set(),
    });
    expect(rows.map((r) => r.suggested_text)).toEqual(['First answer here?']);
    expect([...written.keys()]).toEqual(['a']);
  });
});
