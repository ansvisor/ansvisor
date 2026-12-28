import { describe, expect, it, vi } from 'vitest';

/**
 * A keyword import's writing (#3645, lib/keyword-import-job.js): the call's
 * request and the answer turned into suggestion rows, with repeats left out
 * and each group's topic chosen.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));

const {
  batchRequest,
  batchSchema,
  batchSystem,
  importStages,
  rowsFromAnswer,
  KEYWORD_IMPORT_SOURCE,
} = await import('./keyword-import-job.js');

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
    expect(text).toContain('topic: "Camping"');
    expect(text).toContain('G2: "Boots \\"x\\""');
    expect(text).toContain('"Tents one", "Tents two"');
  });

  it("names each group's stage, or leaves the pick to the model", () => {
    const text = batchRequest({
      brand: { name: 'Acme' },
      groups: [group('a', 'Tents', { stage: 'choose' }), group('b', 'Boots', { stage: null })],
    });
    expect(text).toMatch(/G1: "Tents"\n {2}stage: choose/);
    expect(text).toMatch(/G2: "Boots"\n {2}stage: pick/);
  });
});

describe('batchSystem', () => {
  it('names the language, the count and keeps the brand out', () => {
    const text = batchSystem({
      langName: 'Turkish',
      brandName: 'Acme',
      promptsPerGroup: 3,
    });
    expect(text).toContain('write 3 prompts');
    expect(text).toContain('Do NOT use the brand name "Acme"');
    expect(text).toContain('MUST be written in Turkish');
  });

  it('asks for one place or model a prompt, and fewer prompts before repeats', () => {
    const text = batchSystem({ langName: 'Turkish', brandName: 'Acme', promptsPerGroup: 3 });
    expect(text).toContain('names one place, brand, model or budget');
    expect(text).toContain('never three or more');
    expect(text).toContain('write fewer');
    // Covering every searched keyword squeezed three cities into one question.
    expect(text).not.toContain('cover its most searched keywords');
  });

  it('gives the model only the stages ticked', () => {
    const text = batchSystem({
      langName: 'English',
      brandName: 'Acme',
      promptsPerGroup: 5,
      stages: ['compare', 'choose'],
    });
    expect(text).toContain('among compare, choose');
    expect(text).not.toContain('learn =');
  });
});

describe('importStages', () => {
  it('are the ones ticked, or an older import’s one stage, or all three', () => {
    expect(importStages({ stages: ['choose', 'learn'] })).toEqual(['learn', 'choose']);
    expect(importStages({ stages: null, stage: 'compare' })).toEqual(['compare']);
    expect(importStages({ stages: null, stage: 'balanced' })).toHaveLength(3);
    expect(importStages({})).toHaveLength(3);
  });
});

describe('batchSchema', () => {
  it('takes no stage but the ones ticked', () => {
    const answer = (stage) => ({
      groups: [{ group: 'G1', topic: 't', prompts: [{ text: 'q', stage, keywords: [] }] }],
    });
    const schema = batchSchema(3, ['choose']);
    expect(schema.safeParse(answer('choose')).success).toBe(true);
    expect(schema.safeParse(answer('learn')).success).toBe(false);
  });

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
  const prompt = (text, stage) => ({ text, stage, keywords: [] });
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

  it("keeps a group's own stage, and the model's only for a group without one", () => {
    const { rows } = rowsFromAnswer({
      answer: {
        groups: [
          { group: 'G1', topic: 't', prompts: [prompt('First question here?', 'learn')] },
          {
            group: 'G2',
            topic: 't',
            prompts: [
              prompt('Second question here?', 'compare'),
              prompt('Third question here?', 'learn'),
            ],
          },
        ],
      },
      groups: [group('a', 'Tents', { stage: 'choose' }), group('b', 'Boots', { stage: null })],
      brandId: 'b1',
      importId: 'imp1',
      topicsByKey,
      seen: new Set(),
      stages: ['compare', 'choose'],
    });
    expect(rows.map((r) => r.funnel_stage)).toEqual(['choose', 'compare', null]);
  });

  it("keeps the topic shown beside the group, whatever the model names; one the brand has by now is the brand's", () => {
    const { rows } = rowsFromAnswer({
      answer: {
        groups: [
          {
            group: 'G1',
            topic: 'An eleventh',
            prompts: [prompt('Which tent keeps rain out?', 'learn')],
          },
          { group: 'G2', prompts: [prompt('Which shoes grip on mud?', 'learn')] },
        ],
      },
      groups: [
        group('a', 'Tents', { topic_name: 'Camping' }),
        group('b', 'Trail', { topic_name: 'Trail shoes' }),
      ],
      brandId: 'b1',
      importId: 'i1',
      topicsByKey,
      seen: new Set(),
    });
    expect(rows.map((r) => [r.topic_id, r.topic_name])).toEqual([
      ['topic-camping', 'Camping'],
      [null, 'Trail shoes'],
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
