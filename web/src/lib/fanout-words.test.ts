// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FanoutSubQuery } from '@/lib/actions/fanout';
import {
  OUTLINE_FILLER,
  checkableOnSite,
  fanoutWordKpis,
  fanoutWords,
  wordStems,
} from './fanout-words';

const sq = (
  query: string,
  timesSearched: number,
  prompt = { id: 'p1', text: 'running shoes for wide feet' },
) =>
  ({
    query,
    timesSearched,
    sourcedPrompts: [prompt],
    engines: [],
    tracked: false,
    trackedPromptId: null,
  }) as FanoutSubQuery;

describe('wordStems', () => {
  it('reads words as the site audit outline keeps them', () => {
    expect(wordStems('The best Running Shoes for wide feet, ayakkabıları')).toEqual([
      { stem: 'running', word: 'running' },
      { stem: 'shoe', word: 'shoes' },
      { stem: 'wide', word: 'wide' },
      { stem: 'feet', word: 'feet' },
      { stem: 'ayakkab', word: 'ayakkabilari' },
    ]);
  });

  it('keeps the filler list the server outline skips', () => {
    const server = readFileSync(
      join(__dirname, '../../../server/src/lib/page-matching.js'),
      'utf8',
    );
    const block = server.slice(
      server.indexOf('const FILLER = {'),
      server.indexOf('};', server.indexOf('const FILLER = {')),
    );
    for (const [lang, words] of Object.entries(OUTLINE_FILLER)) {
      const m = block.match(new RegExp(`\\n  ${lang}:([\\s\\S]*?)(?=\\n  [a-z]{2}:|$)`));
      const text = (m?.[1] ?? '')
        .match(/'([^']*)'/g)!
        .map((s) => s.slice(1, -1))
        .join('');
      expect(text, lang).toBe(words);
    }
  });

  it('never checks a year on a page', () => {
    expect(checkableOnSite('2026')).toBe(false);
    expect(checkableOnSite('podiatr')).toBe(true);
  });
});

describe('fanoutWords', () => {
  const words = fanoutWords([
    sq('best running shoes wide toe box 2026', 6),
    sq('wide running shoes reviews 2026', 3),
    sq('podiatrist shoes', 1, { id: 'p2', text: 'shoes for plantar fasciitis' }),
  ]);

  it('weighs each word by the searches that ran it', () => {
    expect(words.searches).toBe(10);
    expect(words.added.map((w) => [w.word, w.searches])).toEqual([
      ['2026', 9],
      ['box', 6],
      ['toe', 6],
      ['reviews', 3],
      ['podiatrist', 1],
    ]);
    expect(words.added[0].share).toBeCloseTo(0.9);
    expect(words.added[0].queries[0]).toBe('best running shoes wide toe box 2026');
    expect(words.added.find((w) => w.word === 'podiatrist')?.prompts).toEqual([
      { id: 'p2', text: 'shoes for plantar fasciitis' },
    ]);
  });

  it('keeps the prompt words the search has and drops the rest', () => {
    expect(words.kept.map((w) => [w.word, w.searches])).toEqual([
      ['shoes', 10],
      ['running', 9],
      ['wide', 9],
    ]);
    expect(words.dropped.map((w) => [w.word, w.searches])).toEqual([
      ['feet', 9],
      ['fasciitis', 1],
      ['plantar', 1],
    ]);
  });

  it('counts the answers that searched and the frequent added words', () => {
    const kpis = fanoutWordKpis(words, [
      { id: 'p1', text: '', totalRuns: 10, runsWithFanout: 4, platforms: [], fanoutPlatforms: [] },
      { id: 'p2', text: '', totalRuns: 6, runsWithFanout: 1, platforms: [], fanoutPlatforms: [] },
    ]);
    expect(kpis).toMatchObject({ answers: 16, answersSearched: 5, searchesPerAnswer: 2 });
    expect(kpis.frequentAdded.map((w) => w.word)).toEqual([
      '2026',
      'box',
      'toe',
      'reviews',
      'podiatrist',
    ]);
  });

  it('leaves out a search for no tracked prompt', () => {
    expect(fanoutWords([{ ...sq('x y z', 4), sourcedPrompts: [] }]).searches).toBe(0);
  });
});
