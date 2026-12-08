import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ all: {}, byPlatform: {}, action: null, reads: [] }));
vi.mock('./reads.js', () => ({
  visibilityAggregates: async (brandId, days, platform = null) => {
    db.reads.push({ brandId, days, platform });
    return platform ? (db.byPlatform[platform] ?? { answers: 0 }) : db.all;
  },
  topOpenAction: async () => db.action,
}));
vi.mock('../action-center/definitions/index.js', () => ({
  loadDefinitions: async () => [{ id: 'close_competitor_gap', name: 'Close Visibility Gap' }],
}));

const {
  DAY_3_COMPETITOR,
  MIN_ANSWERS,
  actionTitle,
  aheadOf,
  barsOf,
  prepareDay3,
  renderDay3Competitor,
  scoreRows,
  windowDays,
} = await import('./day-3-competitor.js');

const brand = { id: 'b1', name: 'Example Bakery' };
const now = new Date('2026-12-04T10:05:00Z');
const comp = (id, name, mention_answers, citation_answers = 0) => ({
  competitor_id: id,
  name,
  mention_answers,
  citation_answers,
  position_factor: null,
});
/** 100 answers: a score of 0.6 × mentions (no citations, no positions). */
const aggregates = (mentions, competitors) => ({
  answers: 100,
  mention_answers: mentions,
  citation_answers: 0,
  position_factor: null,
  by_competitor: competitors,
});

beforeEach(() => {
  db.all = aggregates(20, [
    comp('c1', 'Rival Bakery', 50),
    comp('c2', 'Corner Bakery', 30),
    comp('c3', 'Small Bakery', 10),
    comp('c4', 'Tiny Bakery', 5),
  ]);
  db.byPlatform = {};
  db.action = null;
  db.reads = [];
});

describe('the day-3 competitor e-mail’s data', () => {
  it('reads the last three whole UTC days', () => {
    expect(windowDays(now)).toEqual({ from: '2026-12-02', to: '2026-12-04' });
  });

  it('scores every competitor on the brand’s answers, highest first', () => {
    const rows = scoreRows('Example Bakery', db.all);
    expect(rows.map((row) => [row.name, row.score])).toEqual([
      ['Rival Bakery', 30],
      ['Corner Bakery', 18],
      ['Example Bakery', 12],
      ['Small Bakery', 6],
      ['Tiny Bakery', 3],
    ]);
    // The bars: the brand and the three highest competitors, in score order.
    expect(barsOf(rows).map((row) => row.name)).toEqual([
      'Rival Bakery',
      'Corner Bakery',
      'Example Bakery',
      'Small Bakery',
    ]);
  });

  it('picks the highest competitor, only when it is a whole point ahead', () => {
    expect(aheadOf(scoreRows('Example Bakery', db.all))?.name).toBe('Rival Bakery');
    // The brand leads, ties, or is ahead by less than a shown point.
    expect(aheadOf(scoreRows('Example Bakery', aggregates(60, [comp('c1', 'R', 50)])))).toBeNull();
    expect(aheadOf(scoreRows('Example Bakery', aggregates(50, [comp('c1', 'R', 50)])))).toBeNull();
    expect(aheadOf(scoreRows('Example Bakery', aggregates(20, [])))).toBeNull();
  });

  it('is not ready without enough answers, without competitors, or while the brand leads', async () => {
    db.all = { ...db.all, answers: MIN_ANSWERS - 1 };
    expect(await prepareDay3({ brand, now })).toBeNull();
    db.all = aggregates(20, []);
    expect(await prepareDay3({ brand, now })).toBeNull();
    db.all = aggregates(70, [comp('c1', 'Rival Bakery', 50)]);
    expect(await prepareDay3({ brand, now })).toBeNull();
    // No platform was read for a mail that isn't going out.
    expect(db.reads.every((read) => read.platform === null)).toBe(true);
    expect(await DAY_3_COMPETITOR.prepare({ brand })).toBeNull();
  });

  it('counts the brand and the one ahead on each tracked platform', async () => {
    db.byPlatform = {
      'chatgpt-web': aggregates(4, [
        comp('c2', 'Corner Bakery', 9),
        comp('c1', 'Rival Bakery', 11),
      ]),
      'gemini-web': { answers: 0 },
      'google-aio': aggregates(5, [comp('c2', 'Corner Bakery', 2)]),
    };
    const data = await prepareDay3({ brand, now });
    expect(data.competitor).toBe('Rival Bakery');
    expect(data.mentions).toEqual({ yours: 20, theirs: 50 });
    expect(data.bars).toEqual([
      { name: 'Rival Bakery', score: 30, you: false, ahead: true },
      { name: 'Corner Bakery', score: 18, you: false, ahead: false },
      { name: 'Example Bakery', score: 12, you: true, ahead: false },
      { name: 'Small Bakery', score: 6, you: false, ahead: false },
    ]);
    // Gemini has no answers: it isn't tracked, so it isn't shown.
    expect(data.platforms).toEqual([
      { platform: 'chatgpt-web', yours: 4, theirs: 11 },
      { platform: 'google-aio', yours: 5, theirs: 0 },
    ]);
    expect(db.reads[0]).toEqual({
      brandId: 'b1',
      days: { from: '2026-12-02', to: '2026-12-04' },
      platform: null,
    });
  });

  it('takes the first move from the top open action, else the generic line', async () => {
    expect((await prepareDay3({ brand, now })).move).toBeNull();
    db.action = { id: 'a1', kind: 'close_competitor_gap', payload: {} };
    expect((await prepareDay3({ brand, now })).move).toEqual({
      id: 'a1',
      title: 'Close Visibility Gap',
    });
    db.action = { id: 'a2', kind: 'unknown_kind', payload: {} };
    expect((await prepareDay3({ brand, now })).move).toBeNull();
  });

  it('titles an action by its own title where it carries one, else its definition', () => {
    const names = new Map([['close_competitor_gap', 'Close Visibility Gap']]);
    expect(
      actionTitle({ kind: 'chat_finding', payload: { title: ' Answer pricing ' } }, names),
    ).toBe('Answer pricing');
    expect(actionTitle({ kind: 'close_competitor_gap', payload: { title: 'x' } }, names)).toBe(
      'Close Visibility Gap',
    );
    expect(actionTitle({ kind: 'prompt_improve', payload: {} }, names)).toBeNull();
    expect(
      actionTitle({ kind: 'chat_finding', payload: { title: 'a'.repeat(200) } }, names),
    ).toHaveLength(120);
  });
});

describe('the day-3 competitor e-mail', () => {
  const data = {
    brand: 'Example Bakery',
    days: 3,
    competitor: 'Rival Bakery',
    mentions: { yours: 8, theirs: 23 },
    bars: [
      { name: 'Rival Bakery', score: 58, you: false, ahead: true },
      { name: 'Example Bakery', score: 32, you: true, ahead: false },
    ],
    platforms: [
      { platform: 'chatgpt-web', yours: 4, theirs: 11 },
      { platform: 'google-aio', yours: 1, theirs: 5 },
    ],
    move: { id: 'a1', title: 'Close Visibility Gap' },
  };

  it('renders the mockup’s copy with the brand’s own data', () => {
    const { subject, html } = renderDay3Competitor(data);
    expect(subject).toBe('Rival Bakery is ahead of you in AI answers');
    expect(html).toContain('AI recommended Rival Bakery 23 times, Example Bakery 8.');
    expect(html).toContain('Example Bakery · last 3 days');
    expect(html).toContain('AI visibility score, out of 100:');
    expect(html).toContain('Example Bakery (you)');
    expect(html).toContain('width="58%"');
    expect(html.indexOf('Rival Bakery</td>')).toBeLessThan(html.indexOf('Example Bakery (you)'));
    expect(html).toContain('Times each brand was recommended:');
    expect(html).toContain('ChatGPT');
    expect(html).toContain('AI Overviews');
    expect(html).not.toContain('Gemini');
    expect(html).toContain('<b>4</b> vs <b style="color:#B42318;">11</b>');
    expect(html).toContain('Your first move');
    expect(html).toContain('Close Visibility Gap');
    expect(html).toContain('/dashboard/action-center/actions/a1"');
    expect(html).toContain('Start it in the Action Center →');
    expect(html).toContain('See all competitors →');
    expect(html).toContain('+ Add competitors');
    expect(html).toContain('/dashboard/competitors"');
    expect(html).toContain('/dashboard/competitors?add=1"');
    expect(html).toContain('Add more competitors to find more questions you can win.');
    expect(html).toContain('/email/logo-gold.png');
    expect(html).toContain('/dashboard/settings?tab=notifications');
  });

  it('falls back to the Action Center without an action, and drops the platforms without any', () => {
    const { html } = renderDay3Competitor({ ...data, move: null, platforms: [] });
    expect(html).toContain('Find the moves that close the gap with Rival Bakery');
    expect(html).toContain('/dashboard/action-center"');
    expect(html).toContain('Open the Action Center →');
    expect(html).not.toContain('Times each brand was recommended:');
  });

  it('escapes the names and the action’s title', () => {
    const { subject, html } = renderDay3Competitor({
      ...data,
      brand: '<b>Bakery</b>',
      competitor: '<script>alert(1)</script>',
      bars: [
        { name: '<script>alert(1)</script>', score: 58, you: false, ahead: true },
        { name: '<b>Bakery</b>', score: 32, you: true, ahead: false },
      ],
      move: { id: 'a"1', title: 'Fix "this" & <that>' },
    });
    expect(subject).toBe('<script>alert(1)</script> is ahead of you in AI answers');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Bakery</b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Fix &quot;this&quot; &amp; &lt;that&gt;');
    expect(html).toContain('/dashboard/action-center/actions/a%221"');
  });
});
