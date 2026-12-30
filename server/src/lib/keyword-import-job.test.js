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
  want: 3,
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

  it('names the most searched keyword where searches are known, not for a picked one', () => {
    const ask = (extra) =>
      batchRequest({ brand: { name: 'Acme' }, groups: [group('a', 'Tents', extra)] });
    expect(ask()).toContain('most searched: "Tents one"');
    expect(ask({ picked: true })).not.toContain('most searched');
    expect(ask({ keywords: [{ text: 'a' }, { text: 'b' }] })).not.toContain('most searched');
  });

  it("names each group's stage, or leaves the pick to the model", () => {
    const text = batchRequest({
      brand: { name: 'Acme' },
      groups: [group('a', 'Tents', { stage: 'choose' }), group('b', 'Boots', { stage: null })],
    });
    expect(text).toMatch(/G1: "Tents"\n {2}write: 3 prompts\n {2}stage: choose/);
    expect(text).toMatch(/G2: "Boots"\n {2}write: 3 prompts\n {2}stage: pick/);
  });
});

describe("the brand's topics in a call", () => {
  it('names them by id, and asks for another one only when they are given', () => {
    const groups = [group('a', 'Tents')];
    const text = batchRequest({
      brand: { name: 'Acme' },
      groups,
      topics: [{ name: 'Camping' }, { name: 'Trail "shoes"' }],
    });
    expect(text).toContain('T1: "Camping"\nT2: "Trail \\"shoes\\""');
    expect(batchRequest({ brand: { name: 'Acme' }, groups })).not.toContain("The brand's topics");
    const rules = { langName: 'English', brandName: 'Acme' };
    expect(batchSystem({ ...rules, topics: true })).toContain('- TOPIC:');
    expect(batchSystem(rules)).not.toContain('- TOPIC:');
    const answer = {
      groups: [
        { group: 'G1', prompts: [{ text: 'Q?', stage: 'learn', keywords: [], topic: 'T2' }] },
      ],
    };
    const topicOf = (schema) => schema.parse(answer).groups[0].prompts[0].topic;
    expect(topicOf(batchSchema(3, ['learn'], { topics: true }))).toBe('T2');
    expect(topicOf(batchSchema(3, ['learn']))).toBeUndefined();
  });
});

describe('batchSystem', () => {
  it('names the language and keeps the brand out', () => {
    const text = batchSystem({ langName: 'Turkish', brandName: 'Acme' });
    expect(text).toContain('Do NOT use the brand name "Acme"');
    expect(text).toContain('MUST be written in Turkish');
  });

  it('asks for one place or model a prompt, and fewer prompts before repeats', () => {
    const text = batchSystem({ langName: 'Turkish', brandName: 'Acme' });
    expect(text).toContain('names one place, brand, model or budget');
    expect(text).toContain('never three or more');
    expect(text).toContain('write fewer');
    // Covering every searched keyword squeezed three cities into one question.
    expect(text).not.toContain('cover its most searched keywords');
  });

  it('asks for the length picked, a mix without one', () => {
    const of = (length) => batchSystem({ langName: 'Turkish', brandName: 'Acme', length });
    expect(of()).toContain('MIX THE LENGTHS');
    expect(of('short')).toContain('every prompt is 4 to 7 words');
    expect(of('medium')).toContain('every prompt is 8 to 13 words');
    expect(of('detailed')).toContain('every prompt is 14 to 22 words');
    expect(of('short')).not.toContain('MIX THE LENGTHS');
  });

  it('asks for prompts on every keyword only when they were picked so', () => {
    const base = { langName: 'Turkish', brandName: 'Acme' };
    expect(batchSystem(base)).toContain('most different needs');
    expect(batchSystem({ ...base, perKeyword: 2 })).toContain(
      'write exactly 2 prompts for each keyword',
    );
  });

  it('starts a group with its most searched keyword, asked as broad as it is', () => {
    const base = { langName: 'Turkish', brandName: 'Acme' };
    expect(batchSystem(base)).toContain('MOST SEARCHED FIRST');
    // Every keyword gets its own prompts, or every prompt has details: no first one.
    expect(batchSystem({ ...base, perKeyword: 1 })).not.toContain('MOST SEARCHED FIRST');
    expect(batchSystem({ ...base, length: 'detailed' })).not.toContain('MOST SEARCHED FIRST');
  });

  it('gives the model only the stages ticked', () => {
    const text = batchSystem({
      langName: 'English',
      brandName: 'Acme',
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
    const { rows, written, used } = rowsFromAnswer({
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
    expect(written.get(0)).toBe(1);
    expect([...used]).toEqual(['one tent']);
  });

  it('reads the keyword from the text when the model names none', () => {
    const keywords = [
      { text: 'kiralık daire', volume: 900 },
      { text: 'şanlıurfa kiralık daire', volume: 200 },
      { text: 'muğla kiralık daireler', volume: 100 },
    ];
    const say = (text, named) => {
      const { rows, used } = rowsFromAnswer({
        answer: {
          groups: [{ group: 'G1', prompts: [{ text, stage: 'choose', keywords: named }] }],
        },
        groups: [group('a', 'Kiralık daire', { keywords })],
        brandId: 'b1',
        importId: 'imp1',
        topicsByKey: new Map(),
        seen: new Set(),
      });
      return [rows[0].source_data.keywords, rows[0].est_volume, used.size];
    };
    // The longest one only: the plain keyword waits for a prompt of its own.
    expect(say('Şanlıurfa kiralık daire fiyatları ne kadar?', [])).toEqual([
      ['şanlıurfa kiralık daire'],
      200,
      1,
    ]);
    expect(say("Muğla'da kiralık daire arıyorum", ['muğla kiralik ev'])).toEqual([
      ['muğla kiralık daireler'],
      100,
      1,
    ]);
    // Named by the model, or held by none: as before.
    expect(say('Şanlıurfa kiralık daire bul', ['kiralık daire'])[0]).toEqual(['kiralık daire']);
    expect(say('Ev tutarken nelere bakmalıyım?', [])).toEqual([[], null, 0]);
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

  it("puts a prompt plainly about another of the brand's topics under that one, unless the person set the group's", () => {
    const topics = [
      { id: 't-cars', name: 'Cars for sale' },
      { id: 't-offices', name: 'Offices' },
    ];
    const read = (extra) =>
      rowsFromAnswer({
        answer: {
          groups: [
            {
              group: 'G1',
              prompts: [
                { ...prompt('Find me a reliable used car', 'choose'), topic: null },
                { ...prompt('Find me an office to buy downtown', 'choose'), topic: 'T2' },
                // Its own topic, and one the call never named: the group's.
                { ...prompt('Which used vans are cheap to run?', 'choose'), topic: 'T1' },
                { ...prompt('Where do I sell my old car?', 'choose'), topic: 'T9' },
              ],
            },
          ],
        },
        groups: [
          group('a', 'For sale', {
            topic_id: 't-cars',
            topic_name: 'Cars for sale',
            want: 4,
            ...extra,
          }),
        ],
        brandId: 'b1',
        importId: 'i1',
        topicsByKey,
        seen: new Set(),
        topics,
      }).rows.map((r) => [r.topic_id, r.topic_name, r.source_data.ownTopic]);
    const cars = ['t-cars', 'Cars for sale', undefined];
    expect(read()).toEqual([cars, ['t-offices', 'Offices', true], cars, cars]);
    expect(read({ topic_set: true })).toEqual([cars, cars, cars, cars]);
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

  it('keeps no more prompts than a group wants', () => {
    const { rows } = rowsFromAnswer({
      answer: {
        groups: [
          { group: 'G1', prompts: ['One?', 'Two?', 'Three?'].map((q) => prompt(q, 'learn')) },
        ],
      },
      groups: [group('a', 'Tents', { want: 2 })],
      brandId: 'b1',
      importId: 'i1',
      topicsByKey,
      seen: new Set(),
    });
    expect(rows.map((r) => r.suggested_text)).toEqual(['One?', 'Two?']);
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
    expect([...written.keys()]).toEqual([0]);
  });
});
