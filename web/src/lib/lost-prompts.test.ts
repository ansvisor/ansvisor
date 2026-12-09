import { describe, expect, it } from 'vitest';
import {
  cellKey,
  citedPages,
  engineName,
  lostWeeks,
  pageKey,
  parseLostPrompts,
  placeLabel,
  summarizeLost,
  type LostCell,
} from './lost-prompts';

const cell = (over: Partial<LostCell> = {}): LostCell => ({
  promptId: 'p1',
  text: 'best coffee subscriptions',
  platform: 'chatgpt-web',
  kind: 'gone',
  before: { answers: 7, mentions: 7, position: 2 },
  now: { answers: 7, mentions: 0, position: null },
  rival: { competitorId: 'c1', name: 'Northbound', mentions: 5, beforeMentions: 0 },
  ...over,
});

describe('parseLostPrompts', () => {
  it('reads the function’s answer', () => {
    const data = parseLostPrompts({
      complete: true,
      as_of: '2026-12-08',
      last_week_lost: 2,
      regained: 1,
      cells: [
        {
          prompt_id: 'p1',
          text: 'best coffee subscriptions',
          platform: 'chatgpt-web',
          kind: 'gone',
          before: { answers: 7, mentions: 7, position: 2.0 },
          now: { answers: 7, mentions: 0, position: null },
          rival: {
            competitor_id: 'c1',
            name: 'Northbound',
            mentions: 5,
            before_mentions: 0,
          },
        },
        {
          prompt_id: 'p2',
          text: 'skip a delivery',
          platform: 'gemini-web',
          kind: 'dropped',
          before: { answers: 7, mentions: 7, position: '1.0' },
          now: { answers: 7, mentions: 7, position: '3.0' },
          rival: null,
        },
      ],
    });
    expect(data).toEqual({
      complete: true,
      asOf: '2026-12-08',
      lastWeekLost: 2,
      regained: 1,
      cells: [
        cell(),
        {
          promptId: 'p2',
          text: 'skip a delivery',
          platform: 'gemini-web',
          kind: 'dropped',
          before: { answers: 7, mentions: 7, position: 1 },
          now: { answers: 7, mentions: 7, position: 3 },
          rival: null,
        },
      ],
    });
  });

  it('is null for no answer (no access), and leaves out rows it can’t read', () => {
    expect(parseLostPrompts(null)).toBeNull();
    const data = parseLostPrompts({
      as_of: null,
      cells: [{ prompt_id: 'p1', platform: 'chatgpt-web', kind: 'other' }, null, {}],
    });
    expect(data).toEqual({ complete: true, asOf: null, cells: [], lastWeekLost: 0, regained: 0 });
    expect(parseLostPrompts({ complete: false, as_of: 'soon' })?.complete).toBe(false);
  });
});

describe('the two weeks', () => {
  it('ends this week on the latest rollup day and last week the day before it starts', () => {
    expect(lostWeeks('2026-12-08')).toEqual({
      now: { from: '2026-12-02', to: '2026-12-08' },
      before: { from: '2026-11-25', to: '2026-12-01' },
    });
    // Across a month and a year.
    expect(lostWeeks('2027-01-03').before).toEqual({ from: '2026-12-21', to: '2026-12-27' });
  });
});

describe('summarizeLost', () => {
  it('counts the spots, the prompts, and who and where took the most', () => {
    expect(
      summarizeLost([
        cell(),
        cell({ platform: 'gemini-web' }),
        cell({ promptId: 'p2', rival: { ...cell().rival!, name: 'Kettle' } }),
        cell({ promptId: 'p3', platform: 'gemini-web', rival: null }),
      ]),
    ).toEqual({
      losses: 4,
      prompts: 3,
      topRival: { name: 'Northbound', count: 2 },
      // A tie goes to the engine listed first.
      topEngine: { platform: 'chatgpt-web', count: 2 },
    });
    expect(summarizeLost([])).toEqual({ losses: 0, prompts: 0, topRival: null, topEngine: null });
  });
});

describe('the labels', () => {
  it('shows a place only where the brand was named', () => {
    expect(placeLabel({ answers: 7, mentions: 7, position: 1.6 })).toBe('#2');
    expect(placeLabel({ answers: 7, mentions: 0, position: null })).toBeNull();
    expect(placeLabel({ answers: 7, mentions: 3, position: null })).toBeNull();
  });

  it('names engines and keys rows', () => {
    expect(engineName('chatgpt-web')).toBe('ChatGPT');
    expect(engineName('some-new-engine')).toBe('some-new-engine');
    expect(cellKey(cell())).toBe('p1:chatgpt-web');
  });
});

describe('the cited pages', () => {
  it('knows a page by its host and path', () => {
    expect(pageKey('https://www.Example.com/best/?utm=x#top')).toBe('example.com/best');
    expect(pageKey('not a url')).toBe('not a url');
  });

  it('marks each answer’s pages against the other’s', () => {
    const c = (url: string, title = '') => ({ url, title, startIndex: 0, endIndex: 0 });
    const pages = citedPages(
      [
        c('https://brewline.example/subscriptions'),
        c('https://bean.example/list/'),
        c('https://bean.example/list'),
      ],
      [c('https://www.bean.example/list', 'List'), c('https://cupcompare.example/best')],
    );
    expect(pages.before.map((p) => [p.label, p.mark])).toEqual([
      ['brewline.example/subscriptions', 'removed'],
      ['bean.example/list', 'kept'],
    ]);
    expect(pages.now.map((p) => [p.label, p.mark, p.title])).toEqual([
      ['bean.example/list', 'kept', 'List'],
      ['cupcompare.example/best', 'added', ''],
    ]);
    expect(citedPages([], [])).toEqual({ before: [], now: [] });
  });
});
