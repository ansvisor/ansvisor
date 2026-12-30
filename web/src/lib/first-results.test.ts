import { describe, expect, it } from 'vitest';
import {
  FIRST_DAYS_MS,
  dueAnswers,
  fixFirst,
  inFirstDays,
  latestAnswers,
  summarizeFirstResults,
  type FirstAnswer,
  rangeAnswers,
} from './first-results';

const rival = (id: string, position: number | null, mentioned = true) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  position,
  mentioned,
});
const answer = (
  promptId: string,
  brandPosition: number | null,
  rivals: FirstAnswer['rivals'],
): FirstAnswer => ({ promptId, brandPosition, brandMentioned: brandPosition !== null, rivals });

describe('inFirstDays', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  it('holds while every prompt is under three days old', () => {
    expect(inFirstDays([{ createdAt: '2026-12-16T00:00:00Z' }], now)).toBe(true);
    expect(inFirstDays([{ createdAt: new Date(now - FIRST_DAYS_MS - 1).toISOString() }], now)).toBe(
      false,
    );
  });
  it('does not hold with no prompts or an unknown date', () => {
    expect(inFirstDays([], now)).toBe(false);
    expect(inFirstDays([{ createdAt: null }], now)).toBe(false);
  });
});

describe('summarizeFirstResults', () => {
  it('names the competitor ahead on each prompt and the one ahead most often', () => {
    const r = summarizeFirstResults(
      [
        answer('p1', null, [rival('profound', 1), rival('semrush', 3)]),
        answer('p1', null, [rival('profound', 2)]),
        answer('p2', 4, [rival('profound', 1), rival('peec', 6)]),
        answer('p3', 1, [rival('profound', 2)]),
        answer('p4', null, [rival('semrush', null)]),
      ],
      [],
    );
    expect(r.answers).toBe(5);
    expect(r.answersWithBrand).toBe(2);
    expect(r.leaders).toEqual({
      p1: { name: 'Profound', position: 1 },
      p2: { name: 'Profound', position: 1 },
      p4: { name: 'Semrush', position: null },
    });
    expect(r.topRival).toEqual({ id: 'profound', name: 'Profound', promptIds: ['p1', 'p2'] });
    expect(r.rivals.map((l) => [l.name, l.promptIds.length])).toEqual([
      ['Profound', 2],
      ['Semrush', 2],
    ]);
  });

  it('has no leader where the brand comes first or no competitor is named', () => {
    const r = summarizeFirstResults(
      [answer('p1', 1, [rival('profound', 3)]), answer('p2', null, [rival('profound', 1, false)])],
      [],
    );
    expect(r.leaders).toEqual({});
    expect(r.topRival).toBeNull();
  });
});

describe('fixFirst', () => {
  it('picks the led prompt the brand is furthest behind on', () => {
    const r = summarizeFirstResults(
      [answer('p1', 3, [rival('profound', 1)]), answer('p2', null, [rival('profound', 1)])],
      [],
    );
    expect(fixFirst(r, { p1: 3, p2: null })).toBe('p2');
  });
  it('is null when nothing is led', () => {
    expect(fixFirst(summarizeFirstResults([], []), {})).toBeNull();
  });
});

describe('dueAnswers', () => {
  const prompt = (id: string, platforms: string[], regions = ['US']) => ({
    id,
    platforms,
    regions,
  });

  it('is prompts times platforms when each asks the same, shopping aside', () => {
    expect(
      dueAnswers([
        prompt('a', ['chatgpt', 'gemini', 'chatgpt-shopping']),
        prompt('b', ['chatgpt', 'google-ai-mode']),
      ]),
    ).toEqual({ prompts: 2, platforms: 2, answers: 4 });
  });

  it('is only a total when platforms differ or a prompt asks in several locations', () => {
    expect(dueAnswers([prompt('a', ['chatgpt']), prompt('b', ['chatgpt', 'gemini'])])).toEqual({
      prompts: 2,
      platforms: null,
      answers: 3,
    });
    expect(dueAnswers([prompt('a', ['chatgpt'], ['US', 'TR'])])).toEqual({
      prompts: 1,
      platforms: null,
      answers: 2,
    });
    expect(dueAnswers([])).toEqual({ prompts: 0, platforms: null, answers: 0 });
  });
});

describe('latestAnswers', () => {
  const row = (prompt_id: string, platform: string, region: string | null, n: number) => ({
    prompt_id,
    platform,
    region,
    n,
  });
  const prompts = [
    { id: 'a', platforms: ['chatgpt', 'gemini'], regions: ['US'] },
    { id: 'b', platforms: ['chatgpt'], regions: ['US', 'TR'] },
  ];

  it('keeps the latest per prompt, platform and location, of what is still tracked', () => {
    const kept = latestAnswers(
      [
        row('a', 'chatgpt', 'US', 1),
        row('a', 'chatgpt', null, 2),
        row('a', 'google-ai-overview', 'US', 3),
        row('gone', 'chatgpt', 'US', 4),
        row('b', 'chatgpt', 'US', 5),
        row('b', 'chatgpt', 'TR', 6),
        row('b', 'chatgpt', 'DE', 7),
        row('b', 'chatgpt', 'TR', 8),
      ],
      prompts,
    );
    expect(kept.map((r) => r.n)).toEqual([1, 5, 6]);
    expect(kept.length).toBeLessThanOrEqual(dueAnswers(prompts).answers);
  });
});

describe('rangeAnswers', () => {
  const p = (id: string, platforms = ['chatgpt-web', 'gemini-web'], regions = ['TR']) => ({
    id,
    platforms,
    regions,
  });
  const f = (runs: number, mentionAnswers: number) => ({ runs, mentionAnswers });

  it("adds up every day's answers, of the prompts that have some", () => {
    expect(rangeAnswers([p('a'), p('b'), p('c')], { a: f(4, 3), b: f(2, 0) })).toEqual({
      prompts: 2,
      platforms: 2,
      answers: 6,
      answersWithBrand: 3,
    });
    expect(rangeAnswers([p('a')], {})).toBeNull();
  });

  it('names no platform count when prompts differ, or run in several locations', () => {
    expect(
      rangeAnswers([p('a'), p('b', ['chatgpt-web'])], { a: f(2, 0), b: f(1, 0) })?.platforms,
    ).toBeNull();
    const two = [p('a', undefined, ['TR', 'US'])];
    expect(rangeAnswers(two, { a: f(4, 0) })?.platforms).toBeNull();
    expect(rangeAnswers(two, { a: f(2, 0) }, { located: true })?.platforms).toBe(2);
  });
});
