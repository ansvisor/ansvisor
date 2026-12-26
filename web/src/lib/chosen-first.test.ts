// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  chosenFirstCount,
  chosenFirstRate,
  chosenFirstRows,
  parseChosenFirst,
  type ChosenFirst,
} from './chosen-first';
import { firstPlaceRate } from './insights-kpis';

/** Chosen first (#3835): the RPC's payload folded into platforms, and its rates. */

const engine = (platform: string | null, model_used: string, over: object) => ({
  platform,
  model_used,
  ...over,
});

const RAW = {
  complete: true,
  tracked: 4,
  prompts: 3,
  answers: 100,
  placed: 84,
  engines: [
    engine('perplexity-web', 'perplexity-web', { answers: 10, brand: 4 }),
    engine('chatgpt-web', 'chatgpt-web', { answers: 50, brand: 10 }),
    engine('chatgpt', 'gpt-5-mini', { answers: 40, brand: 6 }),
  ],
  rivals: [
    engine('chatgpt-web', 'chatgpt-web', { competitor_id: 'n', firsts: 30 }),
    engine('chatgpt', 'gpt-5-mini', { competitor_id: 'n', firsts: 20 }),
    engine('perplexity-web', 'perplexity-web', { competitor_id: 'n', firsts: 3 }),
  ],
  behind_total: 2,
  behind: [
    {
      prompt_id: 'p1',
      text: 'best trail shoes',
      competitor_id: 'n',
      answers: 40,
      rival: 25,
      brand: 5,
      engines: [
        engine('perplexity-web', 'perplexity-web', { rival: 1, brand: 3 }),
        engine('chatgpt-web', 'chatgpt-web', { rival: 24, brand: 2 }),
      ],
    },
  ],
};
const parsed = parseChosenFirst(RAW) as ChosenFirst;

describe('parseChosenFirst', () => {
  it('folds engines into platforms, in the Overview’s order', () => {
    expect(parsed.platforms.map((p) => p.name)[0]).toBe('ChatGPT');
    expect(parsed.platforms.reduce((n, p) => n + p.answers, 0)).toBe(100);
    expect(chosenFirstCount(parsed, null)).toBe(20);
    expect(chosenFirstCount(parsed, 'n')).toBe(53);
    expect(chosenFirstCount(parsed, 'gone')).toBe(0);
    expect(parsed.none).toBe(16);
  });

  it('names only the platforms a listed prompt’s rival leads on', () => {
    expect(parsed.behind[0].platforms).toHaveLength(1);
    expect(parsed.behind[0].platforms[0]).toMatch(/^ChatGPT/);
    expect(parsed.behindTotal).toBe(2);
  });

  it('gives nothing without access, or on days whose firsts were never counted', () => {
    expect(parseChosenFirst(null)).toBeNull();
    expect(parseChosenFirst({ ...RAW, complete: false })).toBeNull();
  });
});

describe('against Named first', () => {
  // 100 Choose answers: 25 name the brand, 20 of them first.
  it('divides the same firsts by every answer, not by the ones naming the brand', () => {
    expect(firstPlaceRate(20, 25)).toBe(80);
    expect(chosenFirstRate(20, 100)).toBe(20);
  });

  it('falls when answers leave the brand out, where Named first stays', () => {
    expect(firstPlaceRate(20, 25)).toBe(80);
    expect(chosenFirstRate(20, 200)).toBe(10);
  });

  it('is 0 for a brand no answer names, where Named first has no rate', () => {
    expect(firstPlaceRate(0, 0)).toBeNull();
    expect(chosenFirstRate(0, 100)).toBe(0);
  });
});

describe('low sample', () => {
  it('has no rate under 20 answers', () => {
    expect(chosenFirstRate(19, 19)).toBeNull();
    expect(chosenFirstRate(5, 20)).toBe(25);
    expect(chosenFirstRate(0, 0)).toBeNull();
  });
});

describe('chosenFirstRows', () => {
  it('puts the most often first on top, a tie the brand, and leaves a thin platform empty', () => {
    const rows = chosenFirstRows(parsed, [
      { name: 'Quiet', isOwnBrand: false, competitorId: 'q' },
      { name: 'Acme', isOwnBrand: true },
      { name: 'Northwind', isOwnBrand: false, competitorId: 'n' },
    ]);
    expect(rows.map((r) => [r.name, r.all])).toEqual([
      ['Northwind', 53],
      ['Acme', 20],
      ['Quiet', 0],
    ]);
    const thin = parsed.platforms.findIndex((p) => p.answers < 20);
    expect(rows.every((r) => r.cells[thin] === null)).toBe(true);
  });

  it('puts the brand first on a tie', () => {
    const none = { ...parsed, platforms: [{ name: 'ChatGPT', answers: 40, brand: 0, rivals: {} }] };
    const rows = chosenFirstRows(none, [
      { name: 'Quiet', isOwnBrand: false, competitorId: 'q' },
      { name: 'Acme', isOwnBrand: true },
    ]);
    expect(rows[0].name).toBe('Acme');
  });
});
