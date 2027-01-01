import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The reads: the active brands, due actions (lte), drafts in review (a plain
// await), the week (or), the brand's Pulse settings (maybeSingle) and who got
// the old per-brand weekly e-mail this week (notification_sends).
const db = vi.hoisted(() => ({
  brands: [],
  due: [],
  drafts: [],
  week: [],
  settings: null,
  oldSends: [],
}));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      let kind =
        table === 'content_drafts'
          ? 'drafts'
          : table === 'brands'
            ? 'brands'
            : table === 'notification_sends'
              ? 'oldSends'
              : 'due';
      const rows = () => db[kind];
      const chain = {
        select: () => chain,
        in: () => chain,
        not: () => chain,
        lte: () => chain,
        eq: () => chain,
        like: () => chain,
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
// Each brand's choices of each kind: brand → kind → (person → choice).
const audience = vi.hoisted(() => ({ byBrand: {} }));
vi.mock('./choices.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandAudience: async (_org, brand, kind) => audience.byBrand[brand]?.[kind] ?? new Map(),
  ofActiveWorkspaces: async (groups) => groups,
  ofPayingWorkspaces: async (groups) => groups,
}));
const claims = vi.hoisted(() => ({ taken: new Set(), asked: [] }));
vi.mock('./sends.js', async (importOriginal) => ({
  ...(await importOriginal()),
  claimSend: async (send) => {
    claims.asked.push(send);
    const key = `${send.kind}|${send.userId}|${send.subject}`;
    if (claims.taken.has(key)) return false;
    claims.taken.add(key);
    return true;
  },
  markSent: async () => undefined,
}));
// Each brand reader's Pulse and AI Traffic choices: brand → (person → { pulse, traffic }).
const team = vi.hoisted(() => ({ byBrand: {} }));
vi.mock('../pulse/audience.js', () => ({
  emailsOf: async (ids) => ids.map((id) => `${id}@acme.test`),
  teamChoices: async (_org, brand) => team.byBrand[brand] ?? new Map(),
}));
// Each brand's Pulse and AI traffic for the week.
const reads = vi.hoisted(() => ({ metrics: {}, traffic: {}, asked: [] }));
vi.mock('../pulse/metrics.js', () => ({
  computePulseMetrics: async (brandId, opts) => (
    reads.asked.push(['pulse', brandId, opts]),
    reads.metrics[brandId] ?? { kpis: { totalResults: 0 } }
  ),
}));
// Each brand's lost spots for the week (pulse/lost.js).
const lost = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('../pulse/lost.js', () => ({
  readLostWeek: async (brandId, opts) => (
    lost.asked.push([brandId, opts]),
    lost.byBrand[brandId] ?? null
  ),
}));
vi.mock('../traffic-digest/engine.js', () => ({
  readDigestData: async (brandId) => ({ brandId }),
  digestContent: (data) =>
    reads.traffic[data.brandId] ?? { visits: 0, prevVisits: 0, change: null },
}));
vi.mock('../i18n.js', async (importOriginal) => ({
  ...(await importOriginal()),
  uiLanguagesOf: async (ids) => new Map(ids.map((id) => [id, 'en'])),
}));
// Each brand's change first proven last week (proven-week.js).
const proven = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('./proven-week.js', () => ({
  readProvenWeek: async (brandId, since, until) => (
    proven.asked.push([brandId, since, until]),
    proven.byBrand[brandId] ?? null
  ),
}));
// Each brand's conversion set-up line (conversion-setup.js): brand → its admins and managers.
const setupLines = vi.hoisted(() => ({ byBrand: {}, asked: [], kept: [] }));
vi.mock('./conversion-setup.js', () => ({
  SETUP_PATH: '/dashboard/traffic?tab=conversions',
  setupLineFor: async (brand) => {
    setupLines.asked.push(brand);
    const managers = setupLines.byBrand[brand.brandId];
    if (!managers) return null;
    const visits = await brand.visitsOf();
    return visits > 0 ? { visits, managers: new Set(managers) } : null;
  },
  markSetupSent: async (send) => void setupLines.kept.push(send),
}));
// Each brand's week in the Revenue ledger (ai-revenue-week.js); its wording is the module's own.
const revenueReads = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('./ai-revenue-week.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readRevenueWeek: async (brand) => (
    revenueReads.asked.push(brand),
    revenueReads.byBrand[brand.brandId] ?? null
  ),
}));
// Each brand's sharp changes of the week (change-alerts-summary.js).
const changeReads = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('./change-alerts-summary.js', () => ({
  readChanges: async (what) => (
    changeReads.asked.push(what),
    changeReads.byBrand[what.brandId] ?? null
  ),
}));
// Each brand's followed people with a new piece cited (creators-week.js).
const creators = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('./creators-week.js', () => ({
  KIND: 'creators_week',
  CREATORS_PATH: '/dashboard/influencers?tab=following',
  readCreatorsWeek: async (brandId, range) => (
    creators.asked.push([brandId, range.firstDay, range.lastDay]),
    creators.byBrand[brandId] ?? null
  ),
}));
// Each brand's goal with a date (visibility-goal.js).
const goals = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('../visibility-goal.js', () => ({
  readGoal: async (brandId, day) => (goals.asked.push([brandId, day]), goals.byBrand[brandId]),
}));
const sendEmail = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../email.js', () => ({ sendEmail }));

const { BRANDS_LISTED, goalLine, isoWeek, renderWeeklySummary, rivalsLine, sendWeeklySummaries } =
  await import('./weekly-summary.js');
const { translator } = await import('../i18n.js');
const { sendDueActions } = await import('./actions-digest.js');
const { sendDraftsReview } = await import('./drafts-review.js');
const { revenueOf } = await import('./ai-revenue-week.js');

/** A week in the Revenue ledger: 11 orders in lira against the week before, and 4 forms. */
const REVENUE = revenueOf({
  counts: { order: 11, form: 4 },
  totals: {
    orders: {
      count: 11,
      revenue: [{ currency: 'TRY', count: 11, amount: 24900 }],
      prev: { count: 8, revenue: [{ currency: 'TRY', count: 8, amount: 19300 }] },
    },
    forms: { count: 4, goals: [], prev: 2 },
  },
});
const REVENUE_LINE =
  'This week AI brought 11 orders, TRY\u00a024,900 (last week TRY\u00a019,300) · 4 forms.';

const ACME = { name: 'Acme', organization_id: 'o1' };
const BETA = { name: 'Beta', organization_id: 'o1' };
const action = (id, no, extra = {}) => ({
  id,
  brand_id: 'b1',
  action_no: no,
  brand_no: no,
  category: 'fix',
  brands: ACME,
  ...extra,
});
const draft = (id, title, brand = 'b1') => ({
  id,
  brand_id: brand,
  title,
  updated_at: '',
  brands: brand === 'b1' ? ACME : BETA,
});
const MONDAY = new Date('2026-11-23T07:00:00Z');
const TUESDAY = new Date('2026-11-24T07:00:00Z');
const range = { firstDay: '2026-11-16', lastDay: '2026-11-22' };
const map = (entries) => new Map(entries);
/** The week's sharp changes: the brand's fall and a competitor's rise, of 4. */
const CHANGES = {
  total: 4,
  top: [
    {
      platform: 'gemini-web',
      competitorId: null,
      metric: 'visibility',
      window: '3d',
      current: 29.8,
      baseline: 41.2,
      change: -11.4,
      currentAnswers: 1240,
    },
    {
      platform: 'google-ai-mode',
      competitorId: 'c1',
      metric: 'share_of_voice',
      window: '7d',
      current: 30.1,
      baseline: 18,
      change: 12.1,
      currentAnswers: 2870,
    },
  ],
  competitors: new Map([['c1', 'Peec AI']]),
};
const pulse = (kpis = {}) => ({ kpis: { weekRate: 41, weekTrend: 6, totalResults: 900, ...kpis } });

/** The brand names a summary shows, in order. */
const brandNames = (html) =>
  [
    ...html.matchAll(/font-size:16px;font-weight:700;color:#1C1A17;margin-bottom:10px;">([^<]+)</g),
  ].map(([, name]) => name);
/** The tile labels a summary shows, in order. */
const tileLabels = (html) =>
  [...html.matchAll(/font-size:12px;color:#6E685E;margin-top:2px;">([^<]+)</g)].map(
    ([, label]) => label,
  );

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'k');
  vi.stubEnv('RESEND_FROM_EMAIL', 'hi@ansvisor.test');
  vi.stubEnv('PUBLIC_APP_URL', 'https://app.ansvisor.test');
  db.brands = [];
  db.due = [];
  db.drafts = [];
  db.week = [];
  db.settings = null;
  db.oldSends = [];
  audience.byBrand = {};
  team.byBrand = {};
  reads.metrics = {};
  reads.traffic = {};
  reads.asked = [];
  lost.byBrand = {};
  lost.asked = [];
  proven.byBrand = {};
  proven.asked = [];
  claims.taken = new Set();
  claims.asked = [];
  goals.byBrand = {};
  goals.asked = [];
  setupLines.byBrand = {};
  setupLines.asked = [];
  setupLines.kept = [];
  revenueReads.byBrand = {};
  revenueReads.asked = [];
  changeReads.byBrand = {};
  changeReads.asked = [];
  sendEmail.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('the ISO week', () => {
  it('names the week by its Thursday’s year', () => {
    expect(isoWeek(MONDAY)).toBe('2026-W48');
    expect(isoWeek(new Date('2026-12-07T05:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2027-01-01T05:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2025-12-29T05:00:00Z'))).toBe('2026-W01');
  });
});

describe('the summary', () => {
  it('shows each brand with its tiles, what waits next and the week, with the best news first', () => {
    const { subject, html } = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Beta',
            visibility: pulse({ weekRate: 27, weekTrend: -2 }),
            traffic: { visits: 34, prevVisits: 33, change: 4 },
            week: { completed: 1, open: 0, next: [] },
            watchesWaiting: true,
          },
          {
            brand: 'Acme',
            visibility: pulse(),
            traffic: { visits: 128, prevVisits: 108, change: 18 },
            due: [
              action('a1', 5, { due_date: '2026-11-20' }),
              action('a2', 6, { due_date: '2026-11-23' }),
            ],
            drafts: [draft('d1', 'Pricing FAQ')],
            week: { completed: 5, open: 9, next: [action('a1', 5)] },
            watchesWaiting: true,
          },
        ],
      },
      'en',
    );
    expect(subject).toBe('Your week in Ansvisor: 3 things to look at');
    expect(html).toContain('YOUR WEEK · NOV 16 – NOV 22');
    expect(html).toContain('Acme got 18% more visits from AI');
    expect(html).toContain("Here's your week across your 2 brands, in one e-mail.");
    expect(html).toContain('162 AI visits, 2 actions due, 1 draft to review, 6 actions done.');
    // The brand with more waiting first.
    expect(brandNames(html)).toEqual(['Acme', 'Beta']);
    expect(tileLabels(html)).toEqual([
      'Visibility',
      'AI visits',
      'Actions',
      'Drafts',
      'Visibility',
      'AI visits',
    ]);
    expect(html).toContain('▲ up from 35');
    expect(html).toContain('▼ down from 29');
    expect(html).toContain('▲ +18%');
    expect(html).toContain('Next: 2 actions due or late · 1 draft waits for you');
    expect(html).toContain('href="https://app.ansvisor.test/dashboard/action-center/actions"');
    expect(html).toContain('5 actions done last week, 9 open. Up next: AC-05 · Fix.');
    expect(html).toContain('1 action done last week, 0 open. Nothing waiting.');
    expect(html).toContain('>Open this week →</a>');
    expect(html).toContain('href="https://app.ansvisor.test/dashboard/settings?tab=notifications"');
    // Gmail shows no SVG: the summary has no image at all.
    // Gmail drops SVG: the one image is the PNG logo.
    expect(html).not.toMatch(/\.svg/);
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html).toContain('/email/logo-gold.png');
  });

  it('leaves out the parts a person doesn’t get and the brands with nothing to say', () => {
    const { subject, html } = renderWeeklySummary(
      {
        range,
        brands: [
          { brand: 'Acme', drafts: [draft('d1', 'Pricing FAQ')] },
          { brand: 'Beta', visibility: null, traffic: null, due: [], drafts: [], week: null },
        ],
      },
      'en',
    );
    expect(subject).toBe('Your week in Ansvisor: 1 thing to look at');
    expect(brandNames(html)).toEqual(['Acme']);
    expect(tileLabels(html)).toEqual(['Drafts']);
    expect(html).toContain("Here's your week at Acme, in one e-mail.");
    expect(html).toContain(
      'href="https://app.ansvisor.test/dashboard/content/library?tab=in_review"',
    );
    expect(html).not.toContain('Nothing waiting');
  });

  it('says the visibility rise or the week when nothing waits', () => {
    expect(
      renderWeeklySummary({ range, brands: [{ brand: 'Acme', visibility: pulse() }] }, 'en')
        .subject,
    ).toBe("Your week in Ansvisor: Acme's visibility rose to 41/100, up from 35");
    const quiet = renderWeeklySummary(
      { range, brands: [{ brand: 'Acme', week: { completed: 2, open: 5, next: [] } }] },
      'en',
    );
    expect(quiet.subject).toBe('Your week in Ansvisor');
    expect(quiet.html).toContain('Your week at Acme');
    expect(quiet.html).toContain('2 actions done last week, 5 open.');
  });

  it('says the spots lost in AI answers under Visibility, with who took the most and a link', () => {
    const spots = { losses: 4, prompts: 3, lastWeekLost: 0, regained: 0, top: [] };
    const html = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            visibility: {
              ...pulse(),
              lost: { ...spots, rival: { name: 'Kettle & Co', count: 2 } },
            },
          },
          {
            brand: 'Beta',
            visibility: { ...pulse(), lost: { ...spots, losses: 1, prompts: 1, rival: null } },
          },
          { brand: 'Gamma', visibility: { ...pulse(), lost: null } },
        ],
      },
      'en',
    ).html;
    expect(html).toContain(
      '4 spots lost in AI answers, on 3 prompts, against the week before. Kettle &amp; Co took the most. · <a href="https://app.ansvisor.test/dashboard/insights/lost"',
    );
    expect(html).toContain('1 spot lost in AI answers, on 1 prompt, against the week before. · <a');
    expect(html.match(/>See them<\/a>/g)).toHaveLength(2);
  });

  it('says who passed the brand and whom it passed, with Recover or See (plan item 9)', () => {
    const rival = (id, name, theirs, yours) => ({ id, name, theirs, yours });
    const html = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            visibility: {
              ...pulse(),
              rivals: {
                passedYou: [rival('c1', 'Kettle & Co', 58, 56), rival('c2', 'Cedar', 57, 56)],
                youPassed: [rival('c3', 'Bravo', 51, 56)],
                recoverActionId: 'a1',
              },
            },
          },
          {
            brand: 'Beta',
            visibility: {
              ...pulse(),
              rivals: {
                passedYou: [],
                youPassed: [rival('c3', 'Bravo', 51, 56)],
                recoverActionId: null,
              },
            },
          },
          {
            brand: 'Gamma',
            visibility: {
              ...pulse(),
              rivals: { passedYou: [], youPassed: [], recoverActionId: null },
            },
          },
        ],
      },
      'en',
    ).html;
    expect(html).toContain(
      'Rivals: Kettle &amp; Co and Cedar passed you (Kettle &amp; Co 58 vs your 56). You passed Bravo (56 vs 51). · <a href="https://app.ansvisor.test/dashboard/action-center/actions?action=a1',
    );
    expect(html).toContain(
      'Rivals: You passed Bravo (56 vs 51). · <a href="https://app.ansvisor.test/dashboard/competitors?competitor=c3',
    );
    expect(html.match(/Rivals:/g)).toHaveLength(2);
  });

  it('opens the competitor that passed the brand when it has no Recover action yet', () => {
    const t = (key, values) => `${key}${values ? JSON.stringify(values) : ''}`;
    const line = rivalsLine(
      {
        passedYou: [{ id: 'c1', name: 'Acme', theirs: 58, yours: 56 }],
        youPassed: [],
        recoverActionId: null,
      },
      t,
      String,
    );
    expect(line.link.url).toBe('https://app.ansvisor.test/dashboard/competitors?competitor=c1');
    expect(rivalsLine(null, t, String)).toBeNull();
  });

  it('lists the week’s sharp changes under Visibility, with the rest counted and a link', () => {
    const { html } = renderWeeklySummary(
      { range, brands: [{ brand: 'Acme', visibility: pulse(), changes: CHANGES }] },
      'en',
    );
    expect(html).toContain('Sharp changes this week, each held over several days:');
    expect(html).toContain(
      'Gemini: your Visibility score 29.8/100, down from 41.2 (last 3 days, 1,240 answers).',
    );
    expect(html).toContain(
      "Google AI Mode: Peec AI's share of voice 30.1%, up from 18% (last 7 days, 2,870 answers).",
    );
    expect(html).toMatch(
      /And 2 more changes on Brand Visibility\. · <a href="https:\/\/app\.ansvisor\.test\/dashboard\/insights[^"]*"[^>]*>See the changes<\/a>/,
    );
  });

  it('never makes a block of the changes alone, or shows them without visibility', () => {
    expect(
      renderWeeklySummary({ range, brands: [{ brand: 'Acme', changes: CHANGES }] }, 'en'),
    ).toBeNull();
    const { html } = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            traffic: { visits: 34, prevVisits: 33, change: 4 },
            changes: CHANGES,
          },
        ],
      },
      'en',
    );
    expect(html).not.toContain('Sharp changes');
  });

  it('is nothing when no brand has anything to say', () => {
    expect(renderWeeklySummary({ range, brands: [] }, 'en')).toBeNull();
    expect(
      renderWeeklySummary({ range, brands: [{ brand: 'Acme', due: [], drafts: [] }] }, 'en'),
    ).toBeNull();
  });

  it('escapes every name and title', () => {
    const { html } = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: '<script>x</script> & Co',
            traffic: { visits: 3, prevVisits: 1, change: 200 },
            drafts: [draft('d1', '<img src=x onerror=alert(1)>')],
          },
        ],
      },
      'en',
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt; &amp; Co');
    expect(html).not.toContain('<img src=x');
  });

  it('names the change first proven last week, its range and how many more (Proof Engine PR 5)', () => {
    const proof = {
      count: 3,
      title: 'Pricing guide <v2>',
      actionId: 'a9',
      metric: 'visibility',
      effect: 6.24,
      low: 3.1,
      high: 9,
    };
    const { html } = renderWeeklySummary(
      { range, brands: [{ brand: 'Acme', proven: proof }] },
      'en',
    );
    expect(html).toContain(
      'Proven this week: “Pricing guide &lt;v2&gt;” raised visibility 6.2 more than on untouched prompts. (90% range +3.1 to +9) 2 more changes were proven too.',
    );
    expect(html).toContain('dashboard/action-center/actions?action=a9');
    expect(html).toContain('See the proof');
    // Citations, one change, no range, no action: Reports instead.
    const { html: one } = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            proven: { ...proof, count: 1, metric: 'citations', actionId: null, low: null },
          },
        ],
      },
      'tr',
    );
    expect(one).toContain(
      "Bu hafta kanıtlandı: “Pricing guide &lt;v2&gt;” atıfları dokunulmamış Prompt'lara göre 6,2 daha fazla artırdı.",
    );
    expect(one).not.toContain('%90 aralık');
    expect(one).not.toContain('daha kanıtlandı');
    expect(one).toContain('dashboard/reports/impact');
  });

  it('adds the conversion set-up line to a block with news, never makes one', () => {
    const mail = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            brandId: 'b1',
            traffic: { visits: 31, prevVisits: 20, change: 55 },
            setup: { visits: 31 },
          },
          { brand: 'Beta', brandId: 'b2', setup: { visits: 4 } },
        ],
      },
      'en',
    );
    expect(brandNames(mail.html)).toEqual(['Acme']);
    expect(mail.html).toContain(
      'This week 31 visits came from AI. Turn on conversions to see how many filled a form or ordered · <a href="https://app.ansvisor.test/dashboard/traffic?tab=conversions"',
    );
    expect(mail.html).toContain('Set up (no code, 3 minutes)');
    expect(mail.setupBrands).toEqual(['b1']);
    expect(
      renderWeeklySummary({ range, brands: [{ brand: 'Beta', setup: { visits: 4 } }] }, 'en'),
    ).toBeNull();
  });

  it('says what AI visitors brought, after the week’s proof, with a link to the Revenue ledger', () => {
    const proof = {
      count: 1,
      title: 'Pricing guide',
      actionId: 'a9',
      metric: 'visibility',
      effect: 6,
      low: null,
      high: null,
    };
    const { html } = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            brandId: 'b1',
            traffic: { visits: 31, prevVisits: 20, change: 55 },
            proven: proof,
            revenue: REVENUE,
          },
        ],
      },
      'en',
    );
    expect(html).toContain(
      `${REVENUE_LINE} · <a href="https://app.ansvisor.test/dashboard/traffic?tab=conversions"`,
    );
    expect(html).toContain('See the ledger');
    // The proven change's line leads.
    expect(html.indexOf('Proven this week')).toBeLessThan(html.indexOf('This week AI brought'));
  });

  it('makes a block of what AI visitors brought on its own', () => {
    const mail = renderWeeklySummary(
      { range, brands: [{ brand: 'Beta', brandId: 'b2', revenue: REVENUE }] },
      'en',
    );
    expect(brandNames(mail.html)).toEqual(['Beta']);
    expect(mail.html).toContain(REVENUE_LINE);
  });

  it('never puts the conversion set-up line beside the revenue line', () => {
    const mail = renderWeeklySummary(
      {
        range,
        brands: [
          {
            brand: 'Acme',
            brandId: 'b1',
            traffic: { visits: 31, prevVisits: 20, change: 55 },
            revenue: REVENUE,
            setup: { visits: 31 },
          },
        ],
      },
      'en',
    );
    expect(mail.html).toContain(REVENUE_LINE);
    expect(mail.html).not.toContain('Turn on conversions');
    // Not kept as sent: the set-up line didn't go.
    expect(mail.setupBrands).toEqual([]);
  });

  it('counts the brands past the first ten', () => {
    const brands = Array.from({ length: BRANDS_LISTED + 2 }, (_, i) => ({
      brand: `Brand ${String(i).padStart(2, '0')}`,
      week: { completed: 1, open: 1, next: [] },
    }));
    const { html } = renderWeeklySummary({ range, brands }, 'en');
    expect(brandNames(html)).toHaveLength(BRANDS_LISTED);
    expect(html).toContain('And 2 more brands with news this week, in Ansvisor.');
  });
});

describe('sending the summaries', () => {
  beforeEach(() => {
    db.brands = [
      { id: 'b1', name: 'Acme', organization_id: 'o1' },
      { id: 'b2', name: 'Beta', organization_id: 'o1' },
    ];
    db.due = [
      action('a1', 5, { due_date: '2026-11-20', assignee_id: 'ana' }),
      action('a2', 6, { due_date: '2026-11-20', assignee_id: 'bo' }),
    ];
    db.drafts = [draft('d1', 'Pricing FAQ'), draft('d2', 'Beta launch', 'b2')];
    db.week = [action('a1', 5, { status: 'new', priority_score: 10 })];
  });

  it('sends one e-mail per person on Mondays, once a week, with all their brands and only their Weekly parts', async () => {
    audience.byBrand = {
      b1: {
        due_actions: map([
          ['ana', 'weekly'],
          ['bo', 'daily'],
          ['cy', 'weekly'],
        ]),
        drafts_review: map([
          ['ana', 'weekly'],
          ['bo', 'weekly'],
          ['cy', 'off'],
        ]),
        weekly_actions: map([
          ['ana', 'weekly'],
          ['bo', 'off'],
          ['cy', 'off'],
        ]),
      },
      b2: {
        drafts_review: map([
          ['ana', 'weekly'],
          ['bo', 'off'],
        ]),
        weekly_actions: map([
          ['ana', 'off'],
          ['bo', 'off'],
        ]),
      },
    };
    expect(await sendWeeklySummaries(TUESDAY)).toBe(0);
    expect(await sendWeeklySummaries(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail]));
    // Ana: one e-mail with both brands.
    expect(brandNames(mails['ana@acme.test'].html)).toEqual(['Acme', 'Beta']);
    expect(mails['ana@acme.test'].html).toContain('utm_campaign=weekly_summary');
    expect(mails['ana@acme.test'].html).toContain(
      'Next: 1 action due or late · 1 draft waits for you',
    );
    expect(mails['ana@acme.test'].html).toContain(
      '0 actions done last week, 1 open. Up next: AC-05 · Fix.',
    );
    expect(mails['ana@acme.test'].subject).toBe('Your week in Ansvisor: 3 things to look at');
    // Bo: Acme's drafts only (his due actions go daily, Beta's drafts are off).
    expect(brandNames(mails['bo@acme.test'].html)).toEqual(['Acme']);
    expect(tileLabels(mails['bo@acme.test'].html)).toEqual(['Drafts']);
    // Cy: nothing assigned, nothing else chosen.
    expect(mails['cy@acme.test']).toBeUndefined();
    expect(claims.asked.map((c) => [c.kind, c.userId, c.subject])).toEqual([
      ['weekly_summary', 'ana', '2026-W48'],
      ['weekly_summary', 'bo', '2026-W48'],
    ]);
    // Once a week: a second run the same week sends nothing.
    expect(await sendWeeklySummaries(MONDAY)).toBe(0);
  });

  it('adds the week’s proof for those who get the brand’s week, read once for last week', async () => {
    db.due = [];
    db.drafts = [];
    db.week = [];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['ana', 'weekly'],
          ['bo', 'off'],
        ]),
        drafts_review: map([['bo', 'weekly']]),
      },
      b2: { weekly_actions: map([['ana', 'off']]) },
    };
    proven.byBrand = {
      b1: {
        count: 1,
        title: 'Pricing FAQ',
        actionId: 'a1',
        metric: 'visibility',
        effect: 4,
        low: 1.2,
        high: 6.8,
      },
    };
    // A proof alone is news: Ana gets an e-mail with nothing else in it.
    expect(await sendWeeklySummaries(MONDAY)).toBe(1);
    const [[mail]] = sendEmail.mock.calls;
    expect(mail.to).toEqual(['ana@acme.test']);
    expect(mail.html).toContain('Proven this week: “Pricing FAQ” raised visibility 4 more');
    // Read for Acme only (nobody gets Beta's week), Monday to Monday.
    expect(proven.asked).toEqual([['b1', '2026-11-16T07:00:00.000Z', '2026-11-23T07:00:00.000Z']]);
  });

  it('sends nothing to someone who turned every weekly e-mail off', async () => {
    audience.byBrand = {
      b1: {
        due_actions: map([['ana', 'off']]),
        drafts_review: map([['ana', 'daily']]),
        weekly_actions: map([['ana', 'off']]),
      },
    };
    expect(await sendWeeklySummaries(MONDAY)).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends nothing to someone who got this week’s per-brand weekly e-mail', async () => {
    audience.byBrand = { b1: { weekly_actions: map([['ana', 'weekly']]) } };
    db.oldSends = [{ user_id: 'ana' }];
    expect(await sendWeeklySummaries(MONDAY)).toBe(0);
  });

  it('gives the Pulse and AI Traffic to those who chose them Weekly, read for last Monday to Sunday', async () => {
    db.due = [];
    db.drafts = [];
    db.week = [];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['ana', 'off'],
          ['bo', 'off'],
          ['cy', 'off'],
        ]),
      },
      b2: { weekly_actions: map([['ana', 'off']]) },
    };
    team.byBrand = {
      b1: map([
        ['ana', { pulse: 'weekly', traffic: 'weekly' }],
        ['bo', { pulse: 'daily', traffic: 'weekly' }],
        ['cy', { pulse: 'off', traffic: 'off' }],
      ]),
      b2: map([['ana', { pulse: 'weekly', traffic: 'weekly' }]]),
    };
    reads.metrics = { b1: pulse(), b2: pulse({ totalResults: 0 }) };
    reads.traffic = { b1: { visits: 53, prevVisits: 45, change: 18 } };
    expect(await sendWeeklySummaries(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    // Beta had no answers and no AI visits: left out.
    expect(brandNames(mails['ana@acme.test'])).toEqual(['Acme']);
    expect(tileLabels(mails['ana@acme.test'])).toEqual(['Visibility', 'AI visits']);
    expect(tileLabels(mails['bo@acme.test'])).toEqual(['AI visits']);
    expect(mails['cy@acme.test']).toBeUndefined();
    expect(reads.asked[0]).toEqual([
      'pulse',
      'b1',
      { windowDays: 7, now: new Date('2026-11-22T23:59:59.000Z') },
    ]);
    // The lost spots of the same Monday to Sunday, only for a brand with answers.
    expect(lost.asked).toEqual([['b1', { to: '2026-11-22' }]]);
  });

  it('reads the week’s sharp changes once for a brand with visibility, for those who get the Pulse weekly', async () => {
    db.due = [];
    db.drafts = [];
    db.week = [];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['ana', 'off'],
          ['bo', 'off'],
        ]),
      },
      b2: { weekly_actions: map([['ana', 'off']]) },
    };
    team.byBrand = {
      b1: map([
        ['ana', { pulse: 'weekly', traffic: 'off' }],
        ['bo', { pulse: 'daily', traffic: 'weekly' }],
      ]),
      b2: map([['ana', { pulse: 'off', traffic: 'weekly' }]]),
    };
    reads.metrics = { b1: pulse() };
    reads.traffic = {
      b1: { visits: 53, prevVisits: 45, change: 18 },
      b2: { visits: 9, prevVisits: 4, change: 125 },
    };
    changeReads.byBrand = { b1: CHANGES, b2: CHANGES };
    expect(await sendWeeklySummaries(MONDAY)).toBe(2);
    // Beta's Pulse goes to nobody weekly: its changes are not read.
    expect(changeReads.asked).toEqual([
      { brandId: 'b1', organizationId: 'o1', from: '2026-11-16', to: '2026-11-22' },
    ]);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    expect(mails['ana@acme.test']).toContain('Sharp changes this week');
    expect(mails['bo@acme.test']).not.toContain('Sharp changes');
  });

  it('adds the conversion set-up line for admins and managers only, and keeps that it went', async () => {
    db.due = [];
    db.drafts = [];
    db.week = [];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['ana', 'off'],
          ['bo', 'off'],
        ]),
      },
      b2: { weekly_actions: map([['ana', 'off']]) },
    };
    team.byBrand = {
      b1: map([
        ['ana', { pulse: 'off', traffic: 'weekly' }],
        ['bo', { pulse: 'off', traffic: 'weekly' }],
      ]),
      b2: map([['ana', { pulse: 'off', traffic: 'off' }]]),
    };
    reads.traffic = { b1: { visits: 31, prevVisits: 20, change: 55 } };
    setupLines.byBrand = { b1: ['ana'], b2: ['ana'] };
    expect(await sendWeeklySummaries(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    expect(mails['ana@acme.test']).toContain(
      'This week 31 visits came from AI. Turn on conversions to see how many filled a form or ordered',
    );
    expect(mails['ana@acme.test']).toContain('dashboard/traffic?tab=conversions');
    expect(mails['bo@acme.test']).not.toContain('Turn on conversions');
    // Asked once, for the brand with a block to join, for this Monday's week.
    expect(
      setupLines.asked.map(({ brandId, readers, monday }) => [brandId, readers, monday]),
    ).toEqual([['b1', ['ana', 'bo'], '2026-11-23']]);
    expect(setupLines.kept).toEqual([{ userId: 'ana', brandId: 'b1', monday: '2026-11-23' }]);
  });

  it('reads the week’s AI visits for the line when nobody chose AI Traffic', async () => {
    db.due = [];
    db.drafts = [];
    audience.byBrand = { b1: { weekly_actions: map([['ana', 'weekly']]) } };
    reads.traffic = { b1: { visits: 12, prevVisits: 0, change: null } };
    setupLines.byBrand = { b1: ['ana'] };
    expect(await sendWeeklySummaries(MONDAY)).toBe(1);
    const [[mail]] = sendEmail.mock.calls;
    expect(tileLabels(mail.html)).toEqual([]);
    expect(mail.html).toContain('This week 12 visits came from AI.');
  });

  it('gives what AI visitors brought to those who get AI Traffic weekly, read once for last week', async () => {
    db.due = [];
    db.drafts = [];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['ana', 'weekly'],
          ['bo', 'weekly'],
        ]),
      },
    };
    team.byBrand = {
      b1: map([
        ['ana', { pulse: 'off', traffic: 'weekly' }],
        ['bo', { pulse: 'off', traffic: 'off' }],
      ]),
    };
    reads.traffic = { b1: { visits: 31, prevVisits: 20, change: 55 } };
    revenueReads.byBrand = { b1: REVENUE };
    expect(await sendWeeklySummaries(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    expect(mails['ana@acme.test']).toContain(REVENUE_LINE);
    expect(mails['ana@acme.test']).toContain('dashboard/traffic?tab=conversions');
    expect(mails['bo@acme.test']).not.toContain('This week AI brought');
    expect(revenueReads.asked).toEqual([
      {
        brandId: 'b1',
        organizationId: 'o1',
        range: expect.objectContaining({
          start: '2026-11-16T00:00:00.000Z',
          end: '2026-11-23T00:00:00.000Z',
        }),
      },
    ]);
  });

  it('leaves the conversion set-up line out for a brand whose ledger has last week’s figures', async () => {
    db.due = [];
    db.drafts = [];
    audience.byBrand = { b1: { weekly_actions: map([['ana', 'off']]) } };
    team.byBrand = { b1: map([['ana', { pulse: 'off', traffic: 'weekly' }]]) };
    reads.traffic = { b1: { visits: 31, prevVisits: 20, change: 55 } };
    revenueReads.byBrand = { b1: REVENUE };
    setupLines.byBrand = { b1: ['ana'] };
    expect(await sendWeeklySummaries(MONDAY)).toBe(1);
    const [[mail]] = sendEmail.mock.calls;
    expect(mail.html).toContain(REVENUE_LINE);
    expect(mail.html).not.toContain('Turn on conversions');
    expect(setupLines.kept).toEqual([]);
  });

  it('reads the ledger for the set-up line when nobody chose AI Traffic, and says neither', async () => {
    db.due = [];
    db.drafts = [];
    audience.byBrand = { b1: { weekly_actions: map([['ana', 'weekly']]) } };
    reads.traffic = { b1: { visits: 12, prevVisits: 0, change: null } };
    revenueReads.byBrand = { b1: REVENUE };
    setupLines.byBrand = { b1: ['ana'] };
    expect(await sendWeeklySummaries(MONDAY)).toBe(1);
    const [[mail]] = sendEmail.mock.calls;
    expect(mail.html).not.toContain('This week 12 visits came from AI.');
    expect(mail.html).not.toContain('This week AI brought');
    expect(revenueReads.asked.map(({ brandId }) => brandId)).toEqual(['b1']);
    expect(setupLines.kept).toEqual([]);
  });

  it('reads nothing nobody chose', async () => {
    db.brands = [{ id: 'b1', name: 'Acme', organization_id: 'o1' }];
    team.byBrand = { b1: map([['ana', { pulse: 'daily', traffic: 'off' }]]) };
    reads.metrics = { b1: pulse() };
    expect(await sendWeeklySummaries(MONDAY)).toBe(0);
    expect(reads.asked).toEqual([]);
    expect(lost.asked).toEqual([]);
    expect(revenueReads.asked).toEqual([]);
  });
});

describe('the daily e-mails beside the summary', () => {
  beforeEach(() => {
    db.due = [
      action('a1', 5, { due_date: '2026-11-20', assignee_id: 'ana' }),
      action('a2', 6, { due_date: '2026-11-20', assignee_id: 'bo' }),
    ];
    db.drafts = [draft('d1', 'Pricing FAQ')];
    audience.byBrand = {
      b1: {
        due_actions: map([
          ['ana', 'daily'],
          ['bo', 'weekly'],
        ]),
        drafts_review: map([
          ['ana', 'daily'],
          ['bo', 'weekly'],
        ]),
      },
    };
  });

  it('keep going daily, and never send a Weekly choice on its own, Monday included', async () => {
    expect(await sendDueActions(MONDAY)).toBe(1);
    expect(await sendDraftsReview(MONDAY)).toBe(1);
    expect(sendEmail.mock.calls.map(([mail]) => mail.to[0])).toEqual([
      'ana@acme.test',
      'ana@acme.test',
    ]);
    expect(claims.asked.map((c) => c.subject)).toEqual([
      'daily:2026-11-23:b1',
      'daily:2026-11-23:b1',
    ]);
  });
});

describe('the goal with a date (#4235)', () => {
  const GOAL = {
    metric: 'ai_visibility',
    target: 50,
    startsOn: '2026-10-01',
    endsOn: '2027-03-31',
    start: 38,
    now: 43.9,
    status: 'on_track',
  };
  const t = translator('en');
  const line = (over) => goalLine({ ...GOAL, ...over }, t, String, 'en');

  it('says by when, from where, where now and how the pace compares', () => {
    expect(line().text).toMatch(
      /Visibility score 50 by Mar 31: now 43\.9, 38 at the start\. On track\.$/,
    );
    expect(line({ metric: 'leaderboard_rank', target: 3, start: 5, now: 4 }).text).toContain(
      'now #4, #5 at the start',
    );
    expect(line().link.url).toBe('https://app.ansvisor.test/dashboard/insights');
  });

  it('says nothing before it can be judged, or while the brand is paused', () => {
    expect(goalLine(null, t, String, 'en')).toBeNull();
    for (const status of ['early', 'few', 'hold']) expect(line({ status })).toBeNull();
    expect(line({ status: 'ended', now: null, start: null })).toBeNull();
  });

  it('goes to those who get the visibility score, as of last Sunday', async () => {
    db.brands = [{ id: 'b1', ...ACME, is_active: true }];
    audience.byBrand = {
      b1: {
        weekly_actions: map([
          ['u1', 'off'],
          ['u2', 'off'],
        ]),
      },
    };
    team.byBrand = {
      b1: map([
        ['u1', { pulse: 'weekly', traffic: 'off' }],
        ['u2', { pulse: 'off', traffic: 'weekly' }],
      ]),
    };
    reads.metrics = { b1: pulse() };
    reads.traffic = { b1: { visits: 20, prevVisits: 10, change: 100 } };
    goals.byBrand = { b1: GOAL };
    await sendWeeklySummaries(MONDAY);
    expect(goals.asked).toEqual([['b1', '2026-11-22']]);
    const html = (id) => sendEmail.mock.calls.find(([m]) => m.to[0] === `${id}@acme.test`)[0].html;
    expect(html('u1')).toContain('now 43.9, 38 at the start');
    expect(html('u2')).not.toContain('at the start');
  });
});

describe('the people a brand follows (Influencers)', () => {
  const range = { firstDay: '2026-12-21', lastDay: '2026-12-27' };
  const mailOf = (list, locale = 'en') =>
    renderWeeklySummary(
      { range, brands: [{ brand: 'Acme', brandId: 'b1', creators: list }] },
      locale,
    );

  it('names one with the piece, and several without, as news of its own', () => {
    expect(mailOf([{ name: 'Bo', title: 'Brew <b>at</b> home', answers: 2 }]).html).toContain(
      'from those you follow: Bo, “Brew &lt;b&gt;at&lt;/b&gt; home”.',
    );
    const many = ['Ana', 'Bo', 'Cem', 'Duy', 'Eli'].map((name) => ({
      name,
      title: null,
      answers: 1,
    }));
    const { html } = mailOf(many);
    expect(html).toContain('from those you follow: Ana, Bo, and Cem +2.');
    expect(html).toContain('/dashboard/influencers?tab=following');
    expect(mailOf([])).toBeNull();
  });
});
