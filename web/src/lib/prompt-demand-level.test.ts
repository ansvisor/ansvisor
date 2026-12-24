import { describe, expect, it } from 'vitest';
import {
  countsOwnKeywords,
  demandFifths,
  demandKeywords,
  demandLevelOfBars,
  demandThirds,
  promptDemandDetails,
  promptDemandLevels,
  promptsNeedingText,
  type PromptKeywordVolumes,
} from './prompt-demand-level';

const active = (id: string) => ({ id, isActive: true });
/** One keyword per prompt with this many searches. */
const volumesOf = (entries: Record<string, number>) =>
  new Map(
    Object.entries(entries).map(([id, searches]) => [
      id,
      { keywords: [`${id} keyword`], googleVolumes: { [`${id} keyword`]: searches } },
    ]),
  );

describe('promptDemandDetails', () => {
  it("adds up a prompt's keyword searches and ranks the brand's active prompts in fifths", () => {
    const prompts = ['a', 'b', 'c', 'd', 'e'].map(active);
    const details = promptDemandDetails(
      prompts,
      new Map<string, PromptKeywordVolumes>([
        [
          'a',
          { keywords: ['crm', 'crm software'], googleVolumes: { crm: 9000, 'crm software': 1000 } },
        ],
        ['b', { keywords: ['b'], googleVolumes: { b: 5000 } }],
        ['c', { keywords: ['c'], googleVolumes: { c: 900 } }],
        ['d', { keywords: ['d'], googleVolumes: { d: 300 } }],
        ['e', { keywords: ['e'], googleVolumes: { e: 50 } }],
      ]),
    );
    expect(details.get('a')).toEqual({
      bars: 5,
      level: 'high',
      total: 10_000,
      keywords: [
        { keyword: 'crm', searches: 9000 },
        { keyword: 'crm software', searches: 1000 },
      ],
      split: false,
      feeds: [],
      feedsTotal: 0,
      locationCode: null,
    });
    expect(['b', 'c', 'd', 'e'].map((id) => details.get(id)?.bars)).toEqual([4, 3, 2, 1]);
    expect(['b', 'c', 'd', 'e'].map((id) => details.get(id)?.level)).toEqual([
      'high',
      'medium',
      'medium',
      'low',
    ]);
  });

  it('gives a prompt whose keywords have no searches 0 bars, and one without keywords none', () => {
    const prompts = ['a', 'b', 'c'].map(active);
    const details = promptDemandDetails(
      prompts,
      new Map<string, PromptKeywordVolumes>([
        ['a', { keywords: ['a'], googleVolumes: { a: 900 } }],
        ['b', { keywords: ['rare term'], googleVolumes: {} }],
        ['c', { keywords: [], googleVolumes: {} }],
      ]),
    );
    expect(details.get('b')).toEqual({
      bars: 0,
      level: 'low',
      total: 0,
      keywords: [{ keyword: 'rare term', searches: null }],
      split: false,
      feeds: [],
      feedsTotal: 0,
      locationCode: null,
    });
    expect(details.has('c')).toBe(false);
    expect(promptDemandDetails(prompts, new Map()).size).toBe(0);
  });

  it('places a paused prompt among the active ones, without moving them', () => {
    const prompts = [...['a', 'b', 'c', 'd', 'e'].map(active), { id: 'off', isActive: false }];
    const details = promptDemandDetails(
      prompts,
      volumesOf({ a: 900, b: 700, c: 500, d: 300, e: 100, off: 10_000 }),
    );
    expect(details.get('a')?.bars).toBe(5);
    expect(details.get('off')?.bars).toBe(5);
    expect(details.get('e')?.bars).toBe(1);
  });

  it('gives equal totals the same bars', () => {
    const details = promptDemandDetails(
      ['a', 'b', 'c'].map(active),
      volumesOf({ a: 500, b: 500, c: 100 }),
    );
    expect(details.get('a')?.bars).toBe(details.get('b')?.bars);
  });
});

/**
 * The prompt's own keywords (owner, 2026-12-14): the card showed keywords the
 * prompt didn't have, and two near-identical prompts got 1 and 4 bars from
 * whichever broad term the analysis picked. Its own keywords set the bars;
 * the broader searches that feed it are context.
 */
describe("promptDemandDetails with the prompt's own keywords (00626)", () => {
  const analyzed = (
    own: string[],
    volumes: Record<string, number>,
    extra: Partial<PromptKeywordVolumes> = {},
  ): PromptKeywordVolumes => ({
    keywords: Object.keys(volumes),
    promptKeywords: own,
    googleVolumes: volumes,
    locationCode: 2792,
    ...extra,
  });

  it('counts only its own keywords in the bars, the broader ones beside them', () => {
    const details = promptDemandDetails(
      ['platforms', 'tools'].map(active),
      new Map([
        [
          'platforms',
          analyzed(['aeo platforms', 'open source aeo'], {
            'aeo platforms': 90,
            'open source aeo': 50,
            aeo: 27_100,
            'ai seo': 8100,
          }),
        ],
        [
          'tools',
          analyzed(['aeo tools', 'Open-Source AEO'], {
            'aeo tools': 720,
            'open source aeo': 50,
            aeo: 27_100,
          }),
        ],
      ]),
    );
    expect(details.get('platforms')).toEqual({
      bars: 3,
      level: 'medium',
      total: 140,
      keywords: [
        { keyword: 'aeo platforms', searches: 90 },
        { keyword: 'open source aeo', searches: 50 },
      ],
      split: true,
      feeds: [
        { keyword: 'aeo', searches: 27_100 },
        { keyword: 'ai seo', searches: 8100 },
      ],
      feedsTotal: 35_200,
      locationCode: 2792,
    });
    // Google's spelling of an own keyword is still its own.
    expect(details.get('tools')?.total).toBe(770);
    expect(details.get('tools')?.bars).toBe(5);
  });

  it('leaves the bars empty when its own words are searched too little, the broader ones still shown', () => {
    const details = promptDemandDetails(
      ['a', 'niche'].map(active),
      new Map([
        ['a', analyzed(['a term'], { 'a term': 500 })],
        [
          'niche',
          analyzed(
            ['self hosting aeo'],
            { aeo: 27_100 },
            { keywords: ['self hosting aeo', 'aeo'] },
          ),
        ],
      ]),
    );
    expect(details.get('niche')).toMatchObject({
      bars: 0,
      total: 0,
      keywords: [{ keyword: 'self hosting aeo', searches: null }],
      feeds: [{ keyword: 'aeo', searches: 27_100 }],
      feedsTotal: 27_100,
    });
  });

  it("counts every keyword until all the brand's active prompts have their own", () => {
    const volumes = new Map<string, PromptKeywordVolumes>([
      ['new', analyzed(['own term'], { 'own term': 100, broad: 9000 })],
      ['old', { keywords: ['category'], googleVolumes: { category: 5000 } }],
    ]);
    const prompts = ['new', 'old'].map(active);
    expect(countsOwnKeywords(prompts, volumes)).toBe(false);
    const details = promptDemandDetails(prompts, volumes);
    expect(details.get('new')).toMatchObject({ split: false, total: 9100, feeds: [] });
    // A prompt without an analysis doesn't hold the brand back.
    expect(countsOwnKeywords(['new', 'unanalyzed'].map(active), volumes)).toBe(true);
    expect(countsOwnKeywords([], volumes)).toBe(false);
  });

  it("tells a paused prompt's older analysis apart by its words", () => {
    const volumes = new Map<string, PromptKeywordVolumes>([
      ['a', analyzed(['crm software'], { 'crm software': 900 })],
      [
        'off',
        {
          keywords: ['crm for teams', 'sales tools'],
          googleVolumes: { 'crm for teams': 300, 'sales tools': 4000 },
        },
      ],
    ]);
    const prompts = [
      active('a'),
      { id: 'off', isActive: false, text: 'Which CRM works best for small teams?' },
    ];
    expect(promptsNeedingText(prompts, volumes)).toEqual(['off']);
    expect(promptDemandDetails(prompts, volumes).get('off')).toMatchObject({
      split: true,
      total: 300,
      keywords: [{ keyword: 'crm for teams', searches: 300 }],
      feeds: [{ keyword: 'sales tools', searches: 4000 }],
    });
    // Without its text, none of them is its own.
    expect(
      promptDemandDetails([active('a'), { id: 'off', isActive: false }], volumes).get('off'),
    ).toMatchObject({ total: 0, keywords: [] });
  });
});

describe('promptDemandLevels', () => {
  it('is the level of each prompt with Demand', () => {
    const levels = promptDemandLevels(
      ['a', 'b', 'c', 'd', 'e', 'f'].map(active),
      volumesOf({ a: 900, b: 700, c: 500, d: 300, e: 200 }),
    );
    expect(Object.fromEntries(levels)).toEqual({
      a: 'high',
      b: 'high',
      c: 'medium',
      d: 'medium',
      e: 'low',
    });
  });
});

describe('demandKeywords', () => {
  it('lists the keywords the most searched first, and keywords Google returned nothing for last', () => {
    expect(
      demandKeywords({
        keywords: ['Project Tool', 'planning app', 'niche phrase'],
        googleVolumes: { 'project tool': 200, 'planning app': 4400, 'zero term': 0 },
      }),
    ).toEqual([
      { keyword: 'planning app', searches: 4400 },
      { keyword: 'project tool', searches: 200 },
      { keyword: 'zero term', searches: null },
      { keyword: 'niche phrase', searches: null },
    ]);
  });

  it('lists a keyword once however it is spelled', () => {
    expect(
      demandKeywords({
        keywords: ['Open-Source AEO', 'aeo tools'],
        googleVolumes: { 'open source aeo': 50 },
      }),
    ).toEqual([
      { keyword: 'open source aeo', searches: 50 },
      { keyword: 'aeo tools', searches: null },
    ]);
  });

  it('has none for a row without keywords', () => {
    expect(demandKeywords({})).toEqual([]);
    expect(demandKeywords({ keywords: null, googleVolumes: null })).toEqual([]);
  });
});

describe('demandFifths', () => {
  it('splits the values into fifths, equal values alike, 0 for 0 or less', () => {
    const barsOf = demandFifths([1000, 900, 800, 700, 600, 500, 400, 300, 200, 100, 0]);
    expect([1000, 900, 800, 700, 600, 500, 400, 300, 200, 100].map(barsOf)).toEqual([
      5, 5, 4, 4, 3, 3, 2, 2, 1, 1,
    ]);
    expect(barsOf(0)).toBe(0);
    expect(barsOf(-1)).toBe(0);
    // A value from outside the set is placed among them.
    expect(barsOf(5000)).toBe(5);
    expect(barsOf(50)).toBe(1);
  });

  it('gives 0 for anything when no value is above 0, and one value 5', () => {
    expect(demandFifths([])(100)).toBe(0);
    expect(demandFifths([0, 0])(100)).toBe(0);
    expect(demandFifths([40])(40)).toBe(5);
  });
});

describe('demandLevelOfBars', () => {
  it('reads 4 or 5 bars High, 2 or 3 Medium, fewer Low', () => {
    expect([5, 4, 3, 2, 1, 0].map(demandLevelOfBars)).toEqual([
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
    ]);
  });
});

describe('demandThirds', () => {
  it('splits the values into thirds, equal values alike, none for 0 or less', () => {
    const levelOf = demandThirds([900, 700, 500, 300, 200, 100, 0]);
    expect([900, 700, 500, 300, 200, 100].map(levelOf)).toEqual([
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
    ]);
    expect(levelOf(0)).toBeNull();
    expect(levelOf(-1)).toBeNull();
    // A value from outside the set is placed among them.
    expect(levelOf(5000)).toBe('high');
  });

  it('has no level for anything when no value is above 0', () => {
    expect(demandThirds([])(100)).toBeNull();
    expect(demandThirds([0, 0])(100)).toBeNull();
  });

  it('gives one value High', () => {
    expect(demandThirds([40])(40)).toBe('high');
  });
});
