import { beforeEach, describe, expect, it, vi } from 'vitest';

// No database in tests (CI has no Supabase variables).
vi.mock('../../config/supabase.js', () => ({ default: { from: () => ({}) } }));

const db = vi.hoisted(() => ({
  all: {},
  first: {},
  last: {},
  byPlatform: {},
  prompts: 25,
  promptsAdded: 0,
  chats: 0,
  visits: null,
  without: [],
  texts: new Map(),
  reads: [],
  fail: null,
}));
vi.mock('./reads.js', () => ({
  visibilityAggregates: async (brandId, days, platform = null) => {
    db.reads.push({ brandId, days, platform });
    if (platform) return db.byPlatform[platform] ?? { answers: 0 };
    if (days.from === '2026-12-01' && days.to === '2026-12-08') return db.all;
    if (days.to === '2026-12-03') return db.first;
    return db.last;
  },
  promptCount: async (_brandId, { since } = {}) => {
    if (db.fail === 'prompts') throw new Error('down');
    return since ? db.promptsAdded : db.prompts;
  },
  chatsStarted: async () => db.chats,
  aiVisits: async () => db.visits,
  answersWithoutBrand: async () => db.without,
  promptTexts: async (_brandId, ids) =>
    new Map(ids.filter((id) => db.texts.has(id)).map((id) => [id, db.texts.get(id)])),
}));

const {
  DAY_8_OFFER,
  isHardlyUsed,
  missedPromptIds,
  offerPrices,
  prepareDay8,
  renderDay8Offer,
  topCompetitor,
  trialSpan,
} = await import('./day-8-offer.js');

const org = { id: 'o1' };
const brand = { id: 'b1', name: 'Example Bakery' };
const start = new Date('2026-12-01T08:00:00Z');
const agg = (answers, mentions, competitors = []) => ({
  answers,
  mention_answers: mentions,
  citation_answers: 0,
  position_factor: null,
  by_competitor: competitors.map(([id, name, m]) => ({
    competitor_id: id,
    name,
    mention_answers: m,
    citation_answers: 0,
    position_factor: null,
  })),
});
const named = (promptId, competitorId, count = 1) => ({
  prompt_id: promptId,
  competitor_mentions: [{ competitor_id: competitorId, mention_count: count }],
});

beforeEach(() => {
  db.all = agg(25, 3, [
    ['c1', 'Rival Bakery', 14],
    ['c2', 'Corner Bakery', 6],
  ]);
  db.first = agg(12, 2);
  db.last = agg(12, 6);
  db.byPlatform = { 'chatgpt-web': { answers: 10 }, 'gemini-web': { answers: 15 } };
  db.prompts = 25;
  db.promptsAdded = 0;
  db.chats = 0;
  db.visits = null;
  db.without = [named('p1', 'c1'), named('p1', 'c1'), named('p2', 'c1'), named('p3', 'c2')];
  db.texts = new Map([
    ['p1', 'Best bakery for birthday cakes'],
    ['p2', 'Bakery with vegan bread near me'],
    ['p3', 'Cheap bakery'],
  ]);
  db.reads = [];
  db.fail = null;
});

describe('the offer’s prices', () => {
  it('takes half off the first month and the yearly price per month, from the plan config', () => {
    expect(offerPrices()).toEqual([
      {
        plan: 'starter',
        monthly: 49,
        firstMonth: 24.5,
        annual: 470,
        annualPerMonth: 39,
        yearlyPercentOff: 20,
      },
      {
        plan: 'growth',
        monthly: 249,
        firstMonth: 124.5,
        annual: 2390,
        annualPerMonth: 199,
        yearlyPercentOff: 20,
      },
    ]);
    expect(
      offerPrices(
        { starter: { monthly: 100, annual: 900 }, growth: { monthly: 10, annual: 96 } },
        30,
      ).map((p) => [p.firstMonth, p.annualPerMonth, p.yearlyPercentOff]),
    ).toEqual([
      [70, 75, 25],
      [7, 8, 20],
    ]);
  });
});

describe('the day-8 e-mail’s data', () => {
  it('spans the trial’s 7 days, and 3 at each end', () => {
    expect(trialSpan(start)).toEqual({
      times: { from: '2026-12-01T08:00:00.000Z', to: '2026-12-08T08:00:00.000Z' },
      days: { from: '2026-12-01', to: '2026-12-08' },
      first: { from: '2026-12-01', to: '2026-12-03' },
      last: { from: '2026-12-05', to: '2026-12-08' },
    });
  });

  it('calls a trial hardly used when nobody added a prompt or started a chat after day 0', () => {
    expect(isHardlyUsed({ promptsAdded: 0, chats: 0 })).toBe(true);
    expect(isHardlyUsed({ promptsAdded: 1, chats: 0 })).toBe(false);
    expect(isHardlyUsed({ promptsAdded: 0, chats: 2 })).toBe(false);
  });

  it('picks the competitor named most, and the questions it won most', () => {
    expect(topCompetitor(db.all)).toEqual({ id: 'c1', name: 'Rival Bakery', mentions: 14 });
    expect(topCompetitor(agg(10, 1, [['c1', 'Rival', 0]]))).toBeNull();
    expect(missedPromptIds(db.without, 'c1')).toEqual(['p1', 'p2']);
    expect(missedPromptIds([named('p9', 'c1', 0), { prompt_id: 'p8' }], 'c1')).toEqual([]);
  });

  it('gives a hardly used trial the snapshot of what AI said without the brand', async () => {
    const data = await prepareDay8({ org, brand, start });
    expect(data).toEqual({
      variant: 'low',
      brand: 'Example Bakery',
      days: 7,
      competitor: 'Rival Bakery',
      theirs: 14,
      yours: 3,
      answers: 25,
      questions: 25,
      platforms: ['chatgpt-web', 'gemini-web'],
      missed: ['Best bakery for birthday cakes', 'Bakery with vegan bread near me'],
    });
    expect(db.reads.every((read) => read.brandId === 'b1')).toBe(true);
  });

  it('falls back to the used version when no competitor was named', async () => {
    db.all = agg(25, 3, [['c1', 'Rival Bakery', 0]]);
    const data = await prepareDay8({ org, brand, start });
    expect(data.variant).toBe('used');
  });

  it('gives a used trial its recap: prompts, the score and its change, AI visits when connected', async () => {
    db.promptsAdded = 4;
    db.visits = 128;
    const data = await prepareDay8({ org, brand, start });
    // 0.6 × mention share: 30 at the end (6/12), 10 at the start (2/12).
    expect(data).toEqual({
      variant: 'used',
      brand: 'Example Bakery',
      days: 7,
      recap: { prompts: 25, score: 30, change: 20, visits: 128 },
    });
    db.first = agg(5, 1);
    expect((await prepareDay8({ org, brand, start })).recap).toEqual({
      prompts: 25,
      score: 7,
      change: null,
      visits: 128,
    });
  });

  it('still sends the offer without a recap when the trial left no answers, or a read fails', async () => {
    db.chats = 1;
    db.all = agg(0, 0);
    expect(await prepareDay8({ org, brand, start })).toEqual({
      variant: 'used',
      brand: 'Example Bakery',
      days: 7,
      recap: null,
    });
    db.fail = 'prompts';
    db.all = agg(25, 3);
    expect((await prepareDay8({ org, brand, start })).recap).toBeNull();
  });

  it('is for ended trials, from day 8 to day 10, and always ready', async () => {
    expect(DAY_8_OFFER).toMatchObject({
      key: 'day8_offer',
      firstDay: 8,
      lastDay: 10,
      audience: 'ended_unpaid',
    });
    db.all = agg(0, 0);
    expect(
      await DAY_8_OFFER.prepare({ org, brand, day: 8, now: new Date(), start }),
    ).not.toBeNull();
  });
});

describe('the day-8 e-mail', () => {
  const used = {
    variant: 'used',
    brand: 'Example Bakery',
    days: 7,
    recap: { prompts: 25, score: 41, change: 9, visits: 128 },
  };
  const low = {
    variant: 'low',
    brand: 'Example Bakery',
    days: 7,
    competitor: 'Rival Bakery',
    theirs: 14,
    yours: 3,
    answers: 25,
    questions: 25,
    platforms: ['chatgpt-web', 'gemini-web', 'google-aio'],
    missed: ['Best bakery for birthday cakes'],
  };

  it('renders the used version: the offer, the recap, why, prices and Billing', () => {
    const { subject, html } = renderDay8Offer(used);
    expect(subject).toBe('Your free trial has ended. Your next chapter awaits your move');
    expect(html).toContain('Your next chapter is waiting for your move');
    expect(html).toContain('<b>50% off the first month</b>');
    expect(html).toContain('Your 7 days with Example Bakery:');
    expect(html).toContain('Prompts tracked');
    expect(html).toContain('▲ +9 in 7 days');
    expect(html).toContain('>AI visits<');
    expect(html).toContain('Why it matters:');
    expect(html).toContain('Why teams choose Ansvisor');
    expect(html).toContain('<s>$49</s>');
    expect(html).toContain('$24.50');
    expect(html).toContain('<s>$249</s>');
    expect(html).toContain('$124.50');
    expect(html).toContain('Yearly −20%');
    expect(html).toContain('$39<span');
    expect(html).toContain('billed $470/year');
    expect(html).toContain('$199<span');
    expect(html).toContain('billed $2,390/year');
    expect(html).toContain('/dashboard/settings?tab=billing');
    expect(html).toContain('Choose your plan →');
    expect(html).toContain(
      'Limited offer: 50% off your first month on monthly plans. No code needed.',
    );
    expect(html).toContain('First month 50% off, or save 20% yearly.');
    expect(html).toContain('You get this because your Ansvisor free trial ended.');
    expect(html).toContain('/email/logo-gold.png');
    expect(html).not.toMatch(/\.svg/);
  });

  it('leaves out AI visits when not connected, the change when flat, and the recap without data', () => {
    const flat = renderDay8Offer({
      ...used,
      recap: { ...used.recap, change: 0, visits: null },
    }).html;
    expect(flat).not.toContain('>AI visits<');
    expect(flat).not.toContain(' in 7 days');
    expect(renderDay8Offer({ ...used, recap: { ...used.recap, change: -3 } }).html).toContain(
      '▼ −3 in 7 days',
    );
    const bare = renderDay8Offer({ ...used, recap: null }).html;
    expect(bare).not.toContain('Your 7 days with');
    expect(bare).toContain('Choose your plan →');
  });

  it('renders the hardly-used version: the counts, bars and questions answered without them', () => {
    const { subject, html } = renderDay8Offer(low);
    expect(subject).toBe('Your free trial has ended. Your next chapter awaits your move');
    expect(html).toContain('Your free trial has ended · your next chapter awaits');
    expect(html).toContain('AI recommended Rival Bakery 14 times. Example Bakery: 3.');
    expect(html).toContain(
      'Ansvisor asked ChatGPT, Gemini and Google AI 25 questions your buyers ask.',
    );
    expect(html).toContain('Mentions out of 25 answers:');
    expect(html).toContain('Example Bakery (you)');
    expect(html).toContain('width="56%"');
    expect(html).toContain('width="12%"');
    expect(html).toContain('Questions AI answered without you');
    expect(html).toContain('“Best bakery for birthday cakes”');
    expect(html).toContain('· Rival Bakery ✓');
    expect(html).toContain('Buyers asked AI 25 questions. It named Rival Bakery 14 times, you 3.');
    expect(html).toContain('Choose your plan →');
    expect(renderDay8Offer({ ...low, missed: [], platforms: [] }).html).not.toContain(
      'Questions AI answered without you',
    );
    expect(renderDay8Offer({ ...low, platforms: [] }).html).toContain('Ansvisor asked AI 25');
  });

  it('escapes every name and question', () => {
    const evil = '<img src=x onerror=alert(1)>';
    for (const html of [
      renderDay8Offer({ ...used, brand: evil }).html,
      renderDay8Offer({ ...low, brand: evil, competitor: evil, missed: [evil] }).html,
    ]) {
      expect(html).not.toContain('<img src=x');
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    }
  });
});
