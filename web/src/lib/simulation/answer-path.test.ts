import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import {
  answerPath,
  hasPath,
  missedOn,
  missingOn,
  nextQuestions,
  siteGaps,
  type PathAnswer,
  type PathInput,
} from './answer-path';
import { pathWorkbook } from './answer-path-file';
import type { ResultRow } from './results';

const cite = (...urls: string[]) => urls.map((url) => ({ url, title: null }));
const answer = (over: Partial<PathAnswer> = {}): PathAnswer => ({
  platform: 'chatgpt-web',
  mention_count: 0,
  citation_count: 0,
  competitor_mentions: [{ name: 'Rival Inc', mention_count: 2 }],
  citations: [],
  search_queries: [],
  follow_up_questions: [],
  ...over,
});
const times = (n: number, over: Partial<PathAnswer>) =>
  Array.from({ length: n }, () => answer(over));
const page = (url: string, title: string, fetch_status: number | null = 200) => ({
  url,
  title,
  h1: null,
  fetch_status,
});
const audit = (url: string, ...terms: string[]) => ({ url, terms: new Set(terms) });
const blank = (n: number) =>
  Array.from({ length: n }, (_, i) => audit(`https://shop.example/x${i}`, 'other'));

const input = (over: Partial<PathInput> = {}): PathInput => ({
  prompt: { id: 'p1', text: 'Best waterproof trail shoes?' },
  topic: { id: 't1', name: 'Trail shoes', prompts: 4 },
  answers: times(3, {}),
  platforms: ['chatgpt-web', 'gemini-web'],
  tracked: [],
  standings: [],
  sitePages: [],
  audited: [],
  gone: [],
  siteType: 'ecommerce',
  brandDomains: ['shop.example'],
  competitorDomains: ['rival.example'],
  roles: new Map(),
  ...over,
});

describe('the questions asked next', () => {
  it('are ChatGPT’s, the same one counted once however it is written', () => {
    const asked = (platform: string, ...follow_up_questions: string[]) =>
      answer({ platform, follow_up_questions });
    expect(
      nextQuestions(
        [
          asked('chatgpt-web', 'Which last longest?', 'which  last longest', 'Best trail shoes?'),
          asked('chatgpt-web', 'Are they warm?'),
          asked('chatgpt-web', 'Are they warm'),
          asked('gemini-web', 'Not shared by Gemini?'),
        ],
        'best trail shoes',
      ),
    ).toEqual(['Are they warm?', 'Which last longest?']);
  });

  it('say nothing of one that is not tracked or has no answers yet', () => {
    const { questions } = answerPath(
      input({
        answers: times(3, { follow_up_questions: ['One?', 'Two?', 'Three?'] }),
        tracked: [
          { id: 'q1', text: 'one' },
          { id: 'q2', text: 'Two?' },
        ],
        standings: [
          answer({ prompt_id: 'q1', citation_count: 1 }),
          answer({ prompt_id: 'q1' }),
          answer({ prompt_id: 'other' }),
        ],
      }),
    );
    expect(questions).toEqual([
      { text: 'One?', tracked: { answers: 2, present: 1, rival: 'Rival Inc' } },
      { text: 'Two?', tracked: { answers: 0, present: 0, rival: null } },
      { text: 'Three?', tracked: null },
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

  it('are "not on your site" only when enough of it was checked', () => {
    const answers = searched('vegan boots');
    const sitePages = (n: number) =>
      Array.from({ length: n }, (_, i) => page(`https://shop.example/x${i}`, `Page ${i}`));
    expect(places({ answers })).toEqual([['unchecked', undefined]]);
    expect(places({ answers, audited: blank(4), sitePages: sitePages(4) })[0][0]).toBe('unfound');
    expect(places({ answers, audited: blank(5), sitePages: sitePages(11) })[0][0]).toBe('unfound');
    expect(places({ answers, audited: blank(5), sitePages: [] })[0][0]).toBe('unfound');
    expect(places({ answers, audited: blank(5), sitePages: sitePages(10) })[0][0]).toBe('absent');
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
    expect(missingOn(path)).toHaveLength(1);
    expect(answerPath(input({ answers: times(3, searching), sitePages: known })).move).toBe(
      'article',
    );
  });
  it('is none with few answers, or a site we do not know', () => {
    expect(answerPath(input({ answers: times(2, { citations: own, ...searching }) })).move).toBe(
      null,
    );
    expect(answerPath(input({ answers: times(3, searching) })).move).toBeNull();
  });
});

describe('where answers leave the brand out', () => {
  const row = (platform: string, named: number, tell: string, promptKey: string) =>
    ({ platform, promptKey, page: { named, tell } }) as unknown as ResultRow;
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
    expect(hasPath([row('chatgpt-web', 0, 'absent', 'Best shoes?')])).toBe(false);
    expect(hasPath([])).toBe(false);
  });
});

it('saves every row it shows as a table', () => {
  const t = createTranslator({ locale: 'en', messages, namespace: 'simulation.answerPath' });
  const path = answerPath(
    input({
      answers: times(3, {
        follow_up_questions: ['Which last longest?'],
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
    null,
  ]);
  expect(data[4].slice(1, 4)).toEqual([
    'Site AI cites',
    'reddit.com',
    "These answers don't name you",
  ]);
});
