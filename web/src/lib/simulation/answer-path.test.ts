import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { answerPath, hasPath, missedOn, siteGaps, toAdd, type PathInput } from './answer-path';
import { pathWorkbook } from './answer-path-file';
import type { NextQuestion, StoredAnswer } from './next-questions';
import type { ResultRow } from './results';

const cite = (...urls: string[]) => urls.map((url) => ({ url, title: null }));
const answer = (over: Partial<StoredAnswer> = {}): StoredAnswer => ({
  platform: 'chatgpt-web',
  mention_count: 0,
  citation_count: 0,
  competitor_mentions: [{ name: 'Rival Inc', mention_count: 2 }],
  citations: [],
  search_queries: [],
  follow_up_questions: [],
  ...over,
});
const times = (n: number, over: Partial<StoredAnswer>) =>
  Array.from({ length: n }, () => answer(over));
const page = (url: string, title: string, fetch_status: number | null = 200) => ({
  url,
  title,
  h1: null,
  fetch_status,
});
const next = (text: string): NextQuestion => ({ text, sources: ['chatgpt'], spellings: [text] });
const audit = (url: string, ...terms: string[]) => ({ url, terms: new Set(terms) });
const blank = (n: number) =>
  Array.from({ length: n }, (_, i) => audit(`https://shop.example/x${i}`, 'other'));

const input = (over: Partial<PathInput> = {}): PathInput => ({
  prompt: { id: 'p1', text: 'Best waterproof trail shoes?' },
  region: 'TR',
  topic: { id: 't1', name: 'Trail shoes', prompts: 4 },
  answers: times(3, {}),
  platforms: ['chatgpt-web', 'gemini-web'],
  questions: [],
  tracked: new Map(),
  standings: [],
  sitePages: [],
  audited: [],
  gone: [],
  read: [],
  siteType: 'ecommerce',
  brandDomains: ['shop.example'],
  competitorDomains: ['rival.example'],
  roles: new Map(),
  ...over,
});

describe('the questions asked next', () => {
  it('say nothing of one that is not tracked or has no answers yet', () => {
    const [one, two] = [next('One?'), next('Two?')];
    const { questions } = answerPath(
      input({
        questions: [one, two, next('Three?')],
        tracked: new Map([
          [one, { id: 'q1' }],
          [two, { id: 'q2' }],
        ]),
        standings: [
          answer({ prompt_id: 'q1', citation_count: 1 }),
          answer({ prompt_id: 'q1' }),
          answer({ prompt_id: 'other' }),
        ],
      }),
    );
    expect(questions).toEqual([
      {
        text: 'One?',
        sources: ['chatgpt'],
        tracked: { answers: 2, present: 1, rival: 'Rival Inc' },
      },
      { text: 'Two?', sources: ['chatgpt'], tracked: { answers: 0, present: 0, rival: null } },
      { text: 'Three?', sources: ['chatgpt'], tracked: null },
    ]);
  });
});

describe('the searches', () => {
  const searched = (...queries: string[]) =>
    times(3, { search_queries: queries.map((query) => ({ query })) });
  const places = (over: Partial<PathInput>) =>
    answerPath(input(over)).searches.map((s) => [s.place, s.url]);

  it('are looked for on the page, then on the others', () => {
    const answers = searched('waterproof trail shoes', 'trail shoes sizing', 'vegan boots').map(
      (a) => ({ ...a, citations: cite('https://www.shop.example/trail/?ref=1') }),
    );
    expect(
      places({
        answers,
        sitePages: [page('https://shop.example/trail', 'Trail shoes')],
        audited: [
          audit('https://shop.example/trail', 'waterpr', 'trail', 'shoe'),
          audit('https://shop.example/size', 'trail', 'shoe', 'sizing'),
          ...blank(4),
        ],
      }),
    ).toEqual([
      ['here', undefined],
      ['elsewhere', 'https://shop.example/size'],
      ['absent', undefined],
    ]);
  });

  it('are absent from the pages checked, and nothing is said without one', () => {
    const answers = searched('vegan boots');
    expect(places({ answers })).toEqual([['unchecked', undefined]]);
    expect(places({ answers, audited: blank(1) })).toEqual([['absent', undefined]]);
  });

  it('are not checked in a language written without spaces', () => {
    const { searches } = answerPath(
      input({ answers: searched('防水のトレイルシューズ'), audited: blank(9) }),
    );
    expect(searches[0].place).toBe('unchecked');
    expect(siteGaps(searches)).toEqual({ missing: 0, of: 0 });
  });
});

describe('the brand’s own page', () => {
  it('is the most cited one that opens, never the home page', () => {
    const own = answerPath(
      input({
        answers: times(3, {
          citations: cite(
            'https://shop.example/',
            'https://shop.example/tr/',
            'https://shop.example/old',
            'https://shop.example/dead',
            'https://blog.shop.example/guide-to-trails',
          ),
        }),
        sitePages: [page('https://shop.example/dead', 'Dead', 404)],
        gone: ['https://shop.example/old'],
      }),
    ).page;
    expect(own).toMatchObject({ url: 'https://blog.shop.example/guide-to-trails', cited: true });
  });

  it('is one whose title fits when none is cited, and else none', () => {
    const fits = page('https://shop.example/waterproof', 'Best waterproof trail shoes');
    expect(answerPath(input({ sitePages: [fits] })).page).toMatchObject({
      url: fits.url,
      cited: false,
      checked: false,
    });
    const loose = page('https://shop.example/shoes', 'Shoes');
    expect(answerPath(input({ sitePages: [loose] })).page).toBeNull();
  });

  it('is linked to only by pages the site has', () => {
    const { links } = answerPath(
      input({
        sitePages: [
          page('https://shop.example/blog/trail-shoes-guide', 'How to choose trail shoes: a guide'),
          page('https://shop.example/blog/tents', 'How to choose a tent'),
        ],
      }),
    );
    expect(links.map((l) => [l.reader, l.url])).toEqual([
      ['learning', 'https://shop.example/blog/trail-shoes-guide'],
    ]);
  });
});

describe('the sites AI reads', () => {
  it('leave out stores, competitors, the brand and those of unknown kind', () => {
    const { sources, sourceShare } = answerPath(
      input({
        answers: times(5, {
          citations: cite(
            'https://www.reddit.com/r/trail/comments/1',
            'https://shop.example/trail',
            'https://rival.example/x',
            'https://www.amazon.com/dp/1',
            'https://unknown.example/a',
            'https://outdoorblog.example/a',
            'https://othershop.example/a',
          ),
        }),
        roles: new Map([
          ['outdoorblog.example', 'publication'],
          ['othershop.example', 'commerce'],
        ]),
      }),
    );
    expect(sources.map((s) => s.site).sort()).toEqual(['outdoorblog.example', 'reddit.com']);
    expect(sources[0]).toMatchObject({ answers: 5, named: 0, rival: 'Rival Inc' });
    // Two of the six sites that aren't the brand's.
    expect(sourceShare).toBeCloseTo(100 / 3);
  });

  it('are read from the simulated platforms only', () => {
    const { sources, sourceShare } = answerPath(
      input({
        answers: times(5, { platform: 'grok', citations: cite('https://www.reddit.com/r/a') }),
      }),
    );
    expect([sources, sourceShare]).toEqual([[], null]);
  });
});

describe('the suggested step', () => {
  const searching = { search_queries: [{ query: 'vegan boots' }] };
  const known = [page('https://shop.example/tents', 'Tents')];
  const forums = cite('https://www.reddit.com/r/a', 'https://www.quora.com/b');
  const own = cite('https://shop.example/trail');

  it('goes to the sites when most citations go there', () => {
    const answers = times(3, { ...searching, citations: [...forums, ...own] });
    expect(answerPath(input({ answers })).move).toBe('sources');
  });
  it('goes to a page of their own, and to an article without one', () => {
    const answers = times(3, { ...searching, citations: own });
    const path = answerPath(input({ answers }));
    expect(path.move).toBe('page');
    expect(toAdd(path)).toEqual(['vegan boots']);
    expect(answerPath(input({ answers: times(3, searching), sitePages: known })).move).toBe(
      'article',
    );
  });
  it('takes what the page was read to lack over the words of the searches', () => {
    const answers = times(3, { ...searching, citations: own });
    const says = { yes: ['Dry'], no: [], missing: ['Light'], unsure: [] };
    const read = [{ url: 'https://www.shop.example/trail/', says }];
    const path = answerPath(input({ answers, read }));
    expect(path.page).toMatchObject({ checked: true, says });
    expect([path.move, toAdd(path)]).toEqual(['page', ['Light']]);
    const t = createTranslator({ locale: 'en', messages, namespace: 'simulation.answerPath' });
    const { sheets } = pathWorkbook(path, t as never, (kind) => kind);
    expect(JSON.stringify(sheets)).toContain('Not on this page: Light');
    // It lacks nothing: no reason to send anyone there, whatever words it doesn't carry.
    const full = [{ url: read[0].url, says: { ...says, missing: [], unsure: ['Light'] } }];
    expect(answerPath(input({ answers, read: full })).move).toBeNull();
    // Another page's says nothing of this one.
    const other = answerPath(
      input({ answers, read: [{ url: 'https://shop.example/tents', says }] }),
    );
    expect(other.page).not.toHaveProperty('says');
    expect(toAdd(other)).toEqual(['vegan boots']);
  });
  it('is none with few answers, or a site we do not know', () => {
    expect(answerPath(input({ answers: times(2, { citations: own, ...searching }) })).move).toBe(
      null,
    );
    expect(answerPath(input({ answers: times(3, searching) })).move).toBeNull();
  });
});

describe('where answers leave the brand out', () => {
  const row = (platform: string, named: number, tell: string, promptId: string | null) =>
    ({ platform, promptId, page: { named, tell } }) as unknown as ResultRow;
  const ID = '11111111-1111-4111-8111-111111111111';
  it('tells no mention from one in passing', () => {
    const rows = [
      row('chatgpt-web', 0, 'absent', ID),
      row('gemini-web', 3, 'mentioned', ID),
      row('grok', 3, 'recommended', ID),
    ];
    expect(missedOn(rows)).toEqual({ absent: ['chatgpt-web'], passing: ['gemini-web'] });
    expect(hasPath(rows)).toBe(true);
    expect(hasPath(rows.slice(2))).toBe(false);
    // Deleted since: its answers can't be found.
    expect(hasPath([row('chatgpt-web', 0, 'absent', null)])).toBe(false);
    expect(hasPath([])).toBe(false);
  });
});

it('saves every row it shows as a table', () => {
  const t = createTranslator({ locale: 'en', messages, namespace: 'simulation.answerPath' });
  const path = answerPath(
    input({
      questions: [next('Which last longest?')],
      answers: times(3, {
        search_queries: [{ query: 'vegan boots' }],
        citations: cite('https://shop.example/trail', 'https://www.reddit.com/r/a'),
      }),
    }),
  );
  const { sheets, rows } = pathWorkbook(path, t as never, (kind) => kind);
  const data = sheets[0].data as unknown as unknown[][];
  expect(rows).toBe(4);
  expect(data).toHaveLength(5);
  expect(data[1]).toEqual([
    'Best waterproof trail shoes?',
    'Next question',
    'Which last longest?',
    'Not tracked',
    'ChatGPT',
  ]);
  expect(data[4].slice(1, 4)).toEqual([
    'Site AI cites',
    'reddit.com',
    "These answers don't name you",
  ]);
});
