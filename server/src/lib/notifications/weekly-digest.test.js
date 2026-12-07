import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The reads: the active brands, due actions (lte), drafts in review (a plain
// await), the week (or) and the brand's Pulse settings (maybeSingle).
const db = vi.hoisted(() => ({ brands: [], due: [], drafts: [], week: [], settings: null }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      let kind = table === 'content_drafts' ? 'drafts' : table === 'brands' ? 'brands' : 'due';
      const rows = () => db[kind];
      const chain = {
        select: () => chain,
        in: () => chain,
        not: () => chain,
        lte: () => chain,
        eq: () => chain,
        order: () => chain,
        or: () => ((kind = 'week'), chain),
        range: async (from, to) => ({ data: rows().slice(from, to + 1), error: null }),
        maybeSingle: async () => ({ data: db.settings, error: null }),
        then: (resolve) => resolve({ data: rows(), error: null }),
      };
      return chain;
    },
  },
}));
// Each kind's choices: kind → (person → choice).
const audience = vi.hoisted(() => ({ byKind: {} }));
vi.mock('./choices.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandAudience: async (_org, _brand, kind) => audience.byKind[kind] ?? new Map(),
  ofActiveWorkspaces: async (groups) => groups,
}));
const claims = vi.hoisted(() => ({ taken: new Set() }));
vi.mock('./sends.js', async (importOriginal) => ({
  ...(await importOriginal()),
  claimSend: async ({ kind, userId, subject }) => {
    const key = `${kind}|${userId}|${subject}`;
    if (claims.taken.has(key)) return false;
    claims.taken.add(key);
    return true;
  },
  markSent: async () => undefined,
}));
// Each reader's Pulse and AI Traffic choices: person → { pulse, traffic }.
const team = vi.hoisted(() => ({ value: new Map() }));
vi.mock('../pulse/audience.js', () => ({
  emailsOf: async (ids) => ids.map((id) => `${id}@acme.test`),
  teamChoices: async () => team.value,
}));
// The week's Pulse, and its AI traffic (null: none in either week).
const reads = vi.hoisted(() => ({ metrics: null, traffic: null, anyTraffic: true, asked: [] }));
vi.mock('../pulse/metrics.js', () => ({
  computePulseMetrics: async (_brandId, opts) => (reads.asked.push(['pulse', opts]), reads.metrics),
  dailyScores: async () => [],
}));
vi.mock('../traffic-digest/engine.js', () => ({
  readDigestData: async () => reads.traffic?.data ?? { cur: {}, prev: {} },
  digestContent: () => reads.traffic?.content ?? { visits: 0, prevVisits: 0 },
  digestWords: () => ({ share: null, sentences: [] }),
  hasAnyTraffic: async () => reads.anyTraffic,
}));
vi.mock('../i18n.js', async (importOriginal) => ({
  ...(await importOriginal()),
  uiLanguagesOf: async (ids) => new Map(ids.map((id) => [id, 'en'])),
}));
const sendEmail = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../email.js', () => ({ sendEmail }));

const { renderWeeklyDigest, sendWeeklyDigests } = await import('./weekly-digest.js');

const brands = { name: 'Acme', organization_id: 'o1' };
const action = (id, no, extra = {}) => ({
  id,
  brand_id: 'b1',
  action_no: no,
  brand_no: no,
  category: 'fix',
  brands,
  ...extra,
});
const draft = (id, title) => ({ id, brand_id: 'b1', title, updated_at: '', brands });
const MONDAY = new Date('2026-11-23T07:00:00Z');
const TUESDAY = new Date('2026-11-24T07:00:00Z');
const choices = (entries) => new Map(entries);

/** A week's Pulse, as computePulseMetrics gives it. */
const pulse = (kpis = {}, highlights = [], warnings = []) => ({
  windowDays: 7,
  kpis: {
    weekRate: 62,
    weekTrend: 4,
    mentions: 148,
    mentionsChange: 12,
    citations: 37,
    citationsChange: -5,
    visiblePrompts: 41,
    promptCount: 60,
    totalResults: 900,
    ...kpis,
  },
  highlights,
  warnings,
});
const days = [
  '2026-11-16',
  '2026-11-17',
  '2026-11-18',
  '2026-11-19',
  '2026-11-20',
  '2026-11-21',
  '2026-11-22',
];
const scores = days.map((day, i) => ({ day, rate: i === 6 ? null : 40 + i }));
const trafficWeek = {
  data: { cur: { visits: 53 }, prev: { visits: 45 }, untrackedQueries: 21 },
  content: {
    visits: 53,
    prevVisits: 45,
    change: 18,
    citedNotClicked: 8,
    platforms: [
      { platform: 'gemini.google.com', visits: 38 },
      { platform: 'chatgpt.com', visits: 11 },
    ],
  },
};
const range = { firstDay: '2026-11-16', lastDay: '2026-11-22' };
/** The section labels an e-mail shows, in order. */
const labels = (html) =>
  [...html.matchAll(/letter-spacing:\.1em;[^>]*>([^<]+)</g)].map(([, label]) => label);

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'k');
  vi.stubEnv('RESEND_FROM_EMAIL', 'hi@ansvisor.test');
  db.brands = [];
  db.settings = null;
  team.value = new Map();
  reads.metrics = null;
  reads.traffic = null;
  reads.anyTraffic = true;
  reads.asked = [];
  db.due = [];
  db.drafts = [];
  db.week = [];
  audience.byKind = {};
  claims.taken = new Set();
  sendEmail.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('the weekly e-mail', () => {
  it('tells the week first, then a section for each part, with a button each', () => {
    const { subject, html } = renderWeeklyDigest(
      {
        brand: 'Acme',
        today: '2026-11-23',
        range,
        visibility: {
          metrics: pulse(
            {},
            [{ type: 'new_engine', platform: 'perplexity' }],
            [{ type: 'lost_citations', promptText: 'best <b>tools</b>' }],
          ),
          scores,
        },
        traffic: trafficWeek,
        due: [action('a1', 5, { due_date: '2026-11-20' })],
        drafts: [draft('d1', 'Pricing FAQ'), draft('d2', 'A'), draft('d3', 'B'), draft('d4', 'C')],
        week: { completed: 0, open: 9, next: [action('a1', 5)] },
      },
      'en',
    );
    expect(subject).toBe('Acme: your week — score 62, 53 AI visits');
    expect(html).toContain('Week of Nov 16 – Nov 22');
    expect(html).toContain('Your week at Acme');
    expect(html).toContain(
      'Your visibility score rose 4 points to 62. AI assistants sent 53 visitors, 18% more than the week before. 1 action of yours is due or late. 4 drafts wait for your review.',
    );
    expect(labels(html)).toEqual([
      'VISIBILITY IN AI ANSWERS',
      'VISITORS FROM AI ASSISTANTS',
      'WAITING FOR YOU',
      'THE WEEK IN THE ACTION CENTER',
    ]);
    // The Pulse: score, a bar per day, tiles, its win and its warning (escaped).
    expect(html).toContain('▲ 4 pts on the week before');
    expect(html.match(/width:22px;/g)).toHaveLength(7);
    expect(html).toContain('▼ 5');
    expect(html).toContain('First appearance on <strong>Perplexity</strong>');
    expect(html).toContain('best &lt;b&gt;tools&lt;/b&gt;');
    // AI traffic: by platform, and what it missed.
    expect(html).toContain('Gemini');
    expect(html).toContain('8 pages are cited in AI answers but get no clicks.');
    // What waits: the late action and the drafts, three named.
    expect(html).toContain('LATE');
    expect(html).toContain('AC-05 · Fix · due Nov 20, 3 days late');
    expect(html).toContain('Pricing FAQ · A · B · and 1 more');
    expect(html).not.toContain('· C');
    for (const button of [
      'Open Visibility',
      'Open AI Traffic',
      'Open action',
      'Review drafts',
      'Open Actions',
    ]) {
      expect(html).toContain(`>${button}</a>`);
    }
    expect(html).toContain(
      'You get this every Monday because your Acme e-mails are set to Weekly.',
    );
  });

  it('asks to connect AI Traffic in its place for a brand that never had any', () => {
    const { subject, html } = renderWeeklyDigest(
      {
        brand: 'Acme',
        today: '2026-11-23',
        range,
        visibility: { metrics: pulse(), scores },
        traffic: { connect: true },
      },
      'en',
    );
    expect(subject).toBe('Acme: your week — score 62');
    expect(html).toContain('See who AI sends to your site');
    expect(html).toContain('You were named in 148 AI answers this week.');
    expect(html).toContain('>Connect AI Traffic</a>');
  });

  it('leaves out the sections a person doesn’t get', () => {
    const { subject, html } = renderWeeklyDigest(
      { brand: 'Acme', today: '2026-11-23', range, drafts: [draft('d1', 'Pricing FAQ')] },
      'en',
    );
    expect(subject).toBe('Acme: your week');
    expect(labels(html)).toEqual(['WAITING FOR YOU']);
    expect(html).not.toContain('Action Center');
    // The first section has no rule above it.
    expect(html).not.toMatch(/padding:4px 28px 26px;">\s*<div style="border-top/);
  });

  it('says the week in the Action Center when nothing else leads', () => {
    const { html } = renderWeeklyDigest(
      { brand: 'Acme', today: '2026-11-23', range, week: { completed: 2, open: 5, next: [] } },
      'en',
    );
    expect(html).toContain('2 actions were completed in the last seven days.');
  });
});

describe('sending the weekly e-mails', () => {
  beforeEach(() => {
    db.brands = [{ id: 'b1', name: 'Acme', organization_id: 'o1' }];
    db.due = [
      action('a1', 5, { due_date: '2026-11-20', assignee_id: 'ana' }),
      action('a2', 6, { due_date: '2026-11-20', assignee_id: 'bo' }),
    ];
    db.drafts = [draft('d1', 'Pricing FAQ')];
    db.week = [action('a1', 5, { status: 'new', priority_score: 10 })];
  });

  it('sends one e-mail per person and brand on Mondays, once, with only their Weekly sections', async () => {
    audience.byKind = {
      due_actions: choices([
        ['ana', 'weekly'],
        ['bo', 'daily'],
        ['cy', 'weekly'],
      ]),
      drafts_review: choices([
        ['ana', 'weekly'],
        ['bo', 'weekly'],
        ['cy', 'off'],
      ]),
      weekly_actions: choices([
        ['ana', 'weekly'],
        ['bo', 'off'],
        ['cy', 'off'],
      ]),
    };
    expect(await sendWeeklyDigests(TUESDAY)).toBe(0);
    expect(await sendWeeklyDigests(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    // Ana: all three (her due action and the drafts wait together).
    expect(labels(mails['ana@acme.test'])).toEqual([
      'WAITING FOR YOU',
      'THE WEEK IN THE ACTION CENTER',
    ]);
    expect(mails['ana@acme.test']).toContain('AC-05');
    // Bo: drafts only (his due actions go daily); Cy: nothing assigned, nothing else chosen.
    expect(labels(mails['bo@acme.test'])).toEqual(['WAITING FOR YOU']);
    expect(mails['bo@acme.test']).not.toContain('AC-06');
    expect(mails['bo@acme.test']).toContain('Pricing FAQ');
    expect(mails['cy@acme.test']).toBeUndefined();
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);
  });

  it('sends nothing to someone who turned every weekly e-mail off', async () => {
    audience.byKind = {
      due_actions: choices([['ana', 'off']]),
      drafts_review: choices([['ana', 'daily']]),
      weekly_actions: choices([['ana', 'off']]),
    };
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('the Pulse and AI Traffic in the weekly e-mail', () => {
  beforeEach(() => {
    db.brands = [{ id: 'b1', name: 'Acme', organization_id: 'o1' }];
    audience.byKind = {
      weekly_actions: choices([
        ['ana', 'off'],
        ['bo', 'off'],
        ['cy', 'off'],
      ]),
    };
  });

  it('gives each teammate the parts they chose Weekly, read for last Monday to Sunday', async () => {
    team.value = new Map([
      ['ana', { pulse: 'weekly', traffic: 'weekly' }],
      ['bo', { pulse: 'daily', traffic: 'weekly' }],
      ['cy', { pulse: 'off', traffic: 'off' }],
    ]);
    reads.metrics = pulse();
    reads.traffic = trafficWeek;
    expect(await sendWeeklyDigests(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail]));
    expect(labels(mails['ana@acme.test'].html)).toEqual([
      'VISIBILITY IN AI ANSWERS',
      'VISITORS FROM AI ASSISTANTS',
    ]);
    expect(labels(mails['bo@acme.test'].html)).toEqual(['VISITORS FROM AI ASSISTANTS']);
    expect(mails['cy@acme.test']).toBeUndefined();
    // The week ends last Sunday's last second, as the AI Traffic week.
    expect(reads.asked).toEqual([
      ['pulse', { windowDays: 7, now: new Date('2026-11-22T23:59:59.000Z') }],
    ]);
  });

  it('reads nothing nobody chose', async () => {
    team.value = new Map([['ana', { pulse: 'daily', traffic: 'off' }]]);
    reads.metrics = pulse();
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);
    expect(reads.asked).toEqual([]);
  });

  it('leaves out a week without answers, and sends no e-mail for a connect card alone', async () => {
    team.value = new Map([['ana', { pulse: 'weekly', traffic: 'weekly' }]]);
    reads.metrics = pulse({ totalResults: 0 });
    reads.anyTraffic = false;
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);

    reads.metrics = pulse();
    expect(await sendWeeklyDigests(MONDAY)).toBe(1);
    const [[mail]] = sendEmail.mock.calls;
    expect(labels(mail.html)).toEqual(['VISIBILITY IN AI ANSWERS', 'VISITORS FROM AI ASSISTANTS']);
    expect(mail.html).toContain('Connect AI Traffic');
  });

  it('leaves out a quiet week of a brand that has had AI traffic', async () => {
    team.value = new Map([['ana', { pulse: 'weekly', traffic: 'weekly' }]]);
    reads.metrics = pulse();
    reads.anyTraffic = true;
    await sendWeeklyDigests(MONDAY);
    const [[mail]] = sendEmail.mock.calls;
    expect(labels(mail.html)).toEqual(['VISIBILITY IN AI ANSWERS']);
  });
});
