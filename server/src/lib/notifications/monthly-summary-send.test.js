import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  brands: [],
  sends: [],
  ships: [],
  rpc: {},
  settings: null,
  claims: [],
}));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        gte: () => chain,
        lt: () => chain,
        gt: () => chain,
        limit: () => chain,
        order: () => chain,
        range: () => chain,
        or: () => chain,
        update: (row) => {
          db.claims.push(row);
          return chain;
        },
        maybeSingle: async () => ({ data: db.settings, error: null }),
        then: (resolve) =>
          table === 'pulse_settings'
            ? resolve({ data: db.claimed ? [{ brand_id: 'b1' }] : [], error: null })
            : resolve({
                data:
                  table === 'brands' ? db.brands : table === 'ship_events' ? db.ships : db.sends,
                error: null,
              }),
      };
      return chain;
    },
    rpc: async (name) => ({ data: db.rpc[name] ?? null, error: null }),
  },
}));
vi.mock('../rpc-pages.js', () => ({ readAllRpcRows: async (_name, build) => build(0, 999) }));

const rates = vi.hoisted(() => ({ byDay: new Map() }));
vi.mock('../pulse/metrics.js', () => ({
  competitorRates: async (_brandId, _from, _to, days) =>
    rates.byDay.get(days.from) ?? { brandRate: 0, answers: 0, competitors: new Map() },
}));
const people = vi.hoisted(() => ({ audience: new Map(), trial: new Set() }));
vi.mock('./choices.js', () => ({
  brandAudience: async () => people.audience,
  choosing: (audience, value) => [...audience].filter(([, c]) => c === value).map(([id]) => id),
  ofPayingWorkspaces: async (groups) => groups.filter((g) => !people.trial.has(g.organizationId)),
}));
const sent = vi.hoisted(() => ({ mails: [], claims: [] }));
vi.mock('./sends.js', () => ({
  claimSend: async (send) => {
    sent.claims.push(send);
    return true;
  },
  markSent: async () => {},
}));
vi.mock('../email.js', () => ({
  sendEmail: async (mail) => {
    sent.mails.push(mail);
    return true;
  },
}));
vi.mock('../pulse/audience.js', () => ({
  emailsOf: async ([id]) => [`${id}@example.com`],
  sameAddress: (a) => String(a).trim().toLowerCase(),
  // Addresses of the team are left out, as the Pulse does.
  outsideAddresses: async (_org, _brand, list) => list.filter((a) => !a.endsWith('@example.com')),
}));
vi.mock('./proven-week.js', () => ({ readProven: async () => [] }));
const changeReads = vi.hoisted(() => ({ asked: [] }));
vi.mock('./change-alerts-summary.js', () => ({
  readChanges: async (what) => (changeReads.asked.push(what), null),
}));
vi.mock('./ai-revenue-week.js', async (importOriginal) => ({
  ...(await importOriginal()),
  readRevenueWeek: async () => null,
}));
vi.mock('../traffic-digest/engine.js', () => ({ hasAnyTraffic: async () => false }));

const { sendMonthlySummaries, readMonthFigures } = await import('./monthly-summary-send.js');
const { lastMonth } = await import('./monthly-summary.js');

const DEC_1 = new Date('2026-12-01T09:05:00Z');
const brand = { id: 'b1', name: 'Brewline', organization_id: 'o1', tracking_time_zone: null };
const comp = (brandRate, answers, rows = []) => ({
  brandRate,
  answers,
  competitors: new Map(rows.map(([id, name, rate]) => [id, { id, name, rate }])),
});

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 're_test');
  vi.stubEnv('RESEND_FROM_EMAIL', 'hello@example.com');
  db.brands = [brand];
  db.sends = [];
  db.ships = [];
  db.rpc = {};
  db.settings = null;
  db.claims = [];
  db.claimed = true;
  rates.byDay = new Map([
    ['2026-11-01', comp(56, 300, [['a', 'Acme', 58]])],
    ['2026-10-01', comp(50, 280, [['a', 'Acme', 57]])],
  ]);
  people.audience = new Map([
    ['ana', 'on'],
    ['bo', 'off'],
    ['cy', 'on'],
  ]);
  people.trial = new Set();
  sent.mails = [];
  sent.claims = [];
});
afterEach(() => vi.unstubAllEnvs());

describe('sending the monthly summary', () => {
  it('reads the month once and mails each person who has it on, once', async () => {
    db.sends = [{ user_id: 'cy' }];
    db.ships = [{ shipped_by: 'ana', impact_measurements: [{ outcome: 'pending' }] }];
    expect(await sendMonthlySummaries(DEC_1)).toBe(1);
    expect(sent.mails.map((m) => m.to)).toEqual([['ana@example.com']]);
    expect(sent.mails[0].subject).toBe(
      'Brewline rose to 56/100 in AI answers in November, up from 50',
    );
    expect(sent.mails[0].html).toContain('utm_campaign=monthly_summary');
    expect(sent.claims[0]).toMatchObject({
      kind: 'monthly_summary',
      userId: 'ana',
      brandId: 'b1',
      subject: 'monthly:2026-11:b1',
    });
  });

  it('sends nothing to a workspace in its free trial', async () => {
    people.trial = new Set(['o1']);
    expect(await sendMonthlySummaries(DEC_1)).toBe(0);
    expect(sent.mails).toEqual([]);
  });

  it('sends nothing before 09:00 on the 1st, on other days, or for a month without results', async () => {
    expect(await sendMonthlySummaries(new Date('2026-12-01T08:00:00Z'))).toBe(0);
    expect(await sendMonthlySummaries(new Date('2026-12-02T09:00:00Z'))).toBe(0);
    rates.byDay.set('2026-11-01', comp(0, 0));
    expect(await sendMonthlySummaries(DEC_1)).toBe(0);
    expect(sent.mails).toEqual([]);
  });
});

describe('sending it outside the workspace', () => {
  it('mails ticked outside addresses once a month, without the button', async () => {
    people.audience = new Map();
    db.settings = {
      recipients: ['ceo@client.test', 'ana@example.com'],
      monthly_summary: true,
      monthly_summary_sent: '2026-10',
    };
    expect(await sendMonthlySummaries(DEC_1)).toBe(1);
    expect(sent.mails.map((m) => m.to)).toEqual([['ceo@client.test']]);
    expect(sent.mails[0].html).not.toContain('Open the one-page report');
    expect(sent.mails[0].html).toContain(
      "Brewline's team sends you this on the 1st of every month.",
    );
    expect(db.claims).toEqual([{ monthly_summary_sent: '2026-11' }]);
  });

  it('sends nothing outside when not ticked, already sent this month, or claimed by another run', async () => {
    people.audience = new Map();
    db.settings = { recipients: ['ceo@client.test'], monthly_summary: false };
    expect(await sendMonthlySummaries(DEC_1)).toBe(0);
    db.settings = {
      recipients: ['ceo@client.test'],
      monthly_summary: true,
      monthly_summary_sent: '2026-11',
    };
    expect(await sendMonthlySummaries(DEC_1)).toBe(0);
    db.settings.monthly_summary_sent = null;
    db.claimed = false;
    expect(await sendMonthlySummaries(DEC_1)).toBe(0);
    expect(sent.mails).toEqual([]);
  });
});

describe("a brand's month", () => {
  it('compares with the month before, places it among rivals and asks to connect AI traffic', async () => {
    db.ships = [
      { shipped_by: null, impact_measurements: [{ outcome: 'improved' }] },
      { shipped_by: 'ana', impact_measurements: null },
    ];
    const figures = await readMonthFigures(brand, lastMonth('2026-12-01'));
    expect(figures).toMatchObject({
      brand: 'Brewline',
      score: { now: 56, before: 50 },
      board: { rank: 2, of: 2, prevRank: 2, next: { id: 'a', name: 'Acme', gap: 2 } },
      traffic: { connect: true },
      revenue: null,
      shipped: { total: 2, automatic: 1, team: 1, pending: 1 },
      changes: null,
    });
    // The month's sharp changes, within the brand's workspace.
    expect(changeReads.asked.at(-1)).toEqual({
      brandId: brand.id,
      organizationId: brand.organization_id,
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('has no month before for a brand that started in it', async () => {
    rates.byDay.set('2026-10-01', comp(0, 0));
    db.rpc.ai_traffic_merged = { visits: 40 };
    const figures = await readMonthFigures(brand, lastMonth('2026-12-01'));
    expect(figures.score.before).toBeNull();
    expect(figures.board.prevRank).toBeNull();
    expect(figures.traffic).toEqual({ visits: 40, before: 40 });
  });
});
