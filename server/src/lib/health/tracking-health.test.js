import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ tables: {}, rpc: vi.fn(), upserts: [] }));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));

function query(table) {
  const result = { data: db.tables[table] ?? [], error: null };
  const chain = {
    select: () => chain,
    eq: () => chain,
    gte: () => chain,
    in: () => chain,
    order: () => chain,
    maybeSingle: () => Promise.resolve({ data: (db.tables[table] ?? [])[0] ?? null, error: null }),
    upsert: (rows) => {
      db.upserts.push({ table, rows });
      return Promise.resolve({ error: null });
    },
    then: (resolve) => resolve(result),
  };
  return chain;
}

vi.mock('../../config/supabase.js', () => ({
  default: { from: (table) => query(table), rpc: (...args) => db.rpc(...args) },
}));
vi.mock('../../config/plans.js', () => ({ isCloud: () => true }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../email.js', () => mail);
const eligibility = vi.hoisted(() => ({ dailyRunEligible: vi.fn(async () => true) }));
vi.mock('../tracking-brands.js', () => eligibility);

const {
  batchStart,
  summarizeProvider,
  brandRuns,
  summarizeRuns,
  summarizeDatabase,
  alertsDue,
  alertRecipients,
  alertLines,
  sendTrackingAlerts,
  dueBrands,
  LATE_AFTER_MS,
} = await import('./tracking-health.js');

const NOW = Date.parse('2026-12-15T09:30:00Z');
const SETTINGS = {
  balance_after_top_up: null,
  topped_up_at: null,
  warn_days: 3,
  disk_limit_gb: 200,
};
const GiB = 1024 ** 3;

beforeEach(() => {
  db.tables = {};
  db.upserts = [];
  db.rpc.mockReset();
  mail.sendEmail.mockReset();
  delete process.env.TRACKING_ALERT_RECIPIENTS;
  delete process.env.HEALTH_REPORT_RECIPIENTS;
});

describe('batchStart', () => {
  it('is today 02:00 UTC after it, yesterday before it', () => {
    expect(batchStart(NOW).toISOString()).toBe('2026-12-15T02:00:00.000Z');
    expect(batchStart(Date.parse('2026-12-15T01:00:00Z')).toISOString()).toBe(
      '2026-12-14T02:00:00.000Z',
    );
  });
});

describe('summarizeProvider', () => {
  const day = (d, credits, extra = {}) => ({
    day: d,
    provider: 'p',
    credits_used: credits,
    refused_credits: 0,
    refused_rate_limit: 0,
    refused_server: 0,
    refused_other: 0,
    ...extra,
  });

  it("averages the days before today and counts today's refusals", () => {
    const s = summarizeProvider(
      [
        day('2026-12-13', 100),
        day('2026-12-14', 300),
        day('2026-12-15', 50, {
          refused_credits: 4,
          first_credit_refusal_at: '2026-12-15T03:12:00Z',
          last_credit_refusal_at: '2026-12-15T04:00:00Z',
          last_reported_balance: 2,
        }),
      ],
      SETTINGS,
      NOW,
    );
    expect(s.averageCredits).toBe(200);
    expect(s.today).toMatchObject({ credits: 50, refusedCredits: 4 });
    expect(s.lastBalance).toEqual({ balance: 2, at: '2026-12-15T04:00:00Z' });
    expect(s.creditsLeft).toBeNull();
  });

  it('estimates credits and days left from the balance staff entered', () => {
    const s = summarizeProvider(
      [
        day('2026-12-12', 999),
        day('2026-12-13', 100),
        day('2026-12-14', 100),
        day('2026-12-15', 50),
      ],
      { ...SETTINGS, balance_after_top_up: 1000, topped_up_at: '2026-12-13T10:00:00Z' },
      NOW,
    );
    expect(s.creditsLeft).toBe(750);
    expect(s.averageCredits).toBeCloseTo((999 + 100 + 100) / 3);
    expect(s.daysLeft).toBeCloseTo(750 / ((999 + 100 + 100) / 3));
  });
});

describe('brandRuns', () => {
  const brands = [
    { id: 'b1', name: 'Done', tracking_time_zone: null },
    { id: 'b2', name: 'Late', tracking_time_zone: null },
    { id: 'b3', name: 'Never', tracking_time_zone: null },
    { id: 'b4', name: 'Manual only', tracking_time_zone: null },
  ];
  const job = (brand, extra) => ({
    brand_id: brand,
    status: 'completed',
    data: {},
    created_at: '2026-12-15T02:00:05Z',
    started_at: '2026-12-15T02:00:10Z',
    completed_at: '2026-12-15T02:40:00Z',
    ...extra,
  });

  it('marks done, late, not started and missing tasks, problems first', () => {
    const rows = brandRuns({
      brands,
      now: NOW,
      pending: [{ brand_id: 'b1', pending: 2, over_an_hour: 1 }],
      jobs: [
        job('b1', { result: { plannedTasks: 100, resultCount: 90, refusedTasks: 0 } }),
        job('b2', { status: 'active', completed_at: null, progress: { current: 5, total: 50 } }),
        // b3 ran yesterday only, not since today's 02:00.
        job('b3', { created_at: '2026-12-14T02:00:05Z' }),
        job('b4', { data: { immediate: true } }),
      ],
    });
    const by = Object.fromEntries(rows.map((r) => [r.brandId, r]));
    expect(by.b4).toBeUndefined();
    expect(by.b1).toMatchObject({
      status: 'done',
      answered: 90,
      waiting: 2,
      missing: 8,
      problem: true,
    });
    expect(by.b2).toMatchObject({ status: 'running', late: true, answered: 5, planned: 50 });
    expect(by.b3).toMatchObject({ status: 'not_started', problem: true });
    expect(NOW - Date.parse(by.b3.dueAt)).toBeGreaterThan(LATE_AFTER_MS);
  });

  it('counts what the same-day catch-up brought in as answered, not missing', () => {
    const [row] = brandRuns({
      brands: [brands[0]],
      now: NOW,
      pending: [],
      caughtUp: [
        { brand_id: 'b1', platform: 'gemini-web', day: '2026-12-15', caught_up: '6' },
        // Yesterday's, and another brand's: not this run's.
        { brand_id: 'b1', platform: 'gemini-web', day: '2026-12-14', caught_up: 9 },
        { brand_id: 'b2', platform: 'gemini-web', day: '2026-12-15', caught_up: 9 },
      ],
      jobs: [job('b1', { result: { plannedTasks: 100, resultCount: 90, refusedTasks: 8 } })],
    });
    expect(row).toMatchObject({ status: 'done', caughtUp: 6, missing: 4 });
    expect(summarizeRuns([row]).tasks).toMatchObject({ missing: 4, caughtUp: 6 });
  });

  it('reads the day’s run, not a later catch-up of its empty cells', () => {
    const [row] = brandRuns({
      brands: [brands[1]],
      now: NOW,
      pending: [],
      jobs: [
        job('b2', { status: 'active', completed_at: null, progress: { current: 5, total: 50 } }),
        job('b2', {
          created_at: '2026-12-15T05:00:00Z',
          data: { catchUp: { kind: 'day' } },
          result: { plannedTasks: 3, resultCount: 3 },
        }),
      ],
    });
    expect(row).toMatchObject({ status: 'running', planned: 50 });
  });

  it('a run not yet LATE_AFTER_MS old is only queued', () => {
    const early = Date.parse('2026-12-15T03:00:00Z');
    const [row] = brandRuns({
      brands: [brands[2]],
      now: early,
      pending: [],
      jobs: [job('b3', { created_at: '2026-12-14T02:00:05Z' })],
    });
    expect(row).toMatchObject({ status: 'queued', late: false, problem: false });
  });

  it('follows a brand’s tracking time zone', () => {
    const [row] = brandRuns({
      brands: [{ id: 'b1', name: 'Istanbul', tracking_time_zone: 'Europe/Istanbul' }],
      now: NOW,
      pending: [],
      jobs: [
        job('b1', {
          created_at: '2026-12-15T00:00:10Z',
          result: { plannedTasks: 1, resultCount: 1 },
        }),
      ],
    });
    expect(row.zone).toBe('Europe/Istanbul');
    expect(row.dueAt).toBe('2026-12-15T00:00:00.000Z');
    expect(row.status).toBe('done');
  });
});

describe('summarizeRuns', () => {
  it('counts and gives each zone its last finish', () => {
    const rows = [
      {
        zone: 'UTC',
        status: 'done',
        dueAt: '2026-12-15T02:00:00Z',
        finishedAt: '2026-12-15T03:05:00Z',
        planned: 10,
        answered: 10,
        waiting: 0,
        waitingOverAnHour: 0,
        missing: 0,
        late: false,
      },
      {
        zone: 'UTC',
        status: 'done',
        dueAt: '2026-12-15T02:00:00Z',
        finishedAt: '2026-12-15T02:30:00Z',
        planned: 5,
        answered: 4,
        waiting: 0,
        waitingOverAnHour: 0,
        missing: 1,
        late: false,
      },
      {
        zone: 'Europe/Berlin',
        status: 'running',
        dueAt: '2026-12-15T02:00:00Z',
        finishedAt: null,
        planned: 8,
        answered: 2,
        waiting: 6,
        waitingOverAnHour: 6,
        missing: 0,
        late: true,
      },
    ];
    const s = summarizeRuns(rows);
    expect(s.counts).toMatchObject({ due: 3, done: 2, running: 1, late: 1 });
    expect(s.tasks).toMatchObject({ planned: 23, answered: 16, waiting: 6, missing: 1 });
    expect(s.zones.find((z) => z.zone === 'UTC').lastFinishedAt).toBe('2026-12-15T03:05:00Z');
    expect(s.zones.find((z) => z.zone === 'Europe/Berlin').lastFinishedAt).toBeNull();
  });
});

describe('summarizeDatabase', () => {
  it('gives the disk share and the growth since the oldest day of the week', () => {
    const d = summarizeDatabase(
      {
        database_bytes: 150 * GiB,
        results_bytes: 50 * GiB,
        results_rows: 9,
        citations_bytes: 60 * GiB,
        citations_rows: 8,
      },
      [
        {
          day: '2026-12-09',
          database_bytes: 140 * GiB,
          results_bytes: 46 * GiB,
          citations_bytes: 55 * GiB,
        },
        {
          day: '2026-12-12',
          database_bytes: 145 * GiB,
          results_bytes: 48 * GiB,
          citations_bytes: 58 * GiB,
        },
      ],
      SETTINGS,
      NOW,
    );
    expect(d.share).toBeCloseTo(0.75);
    expect(d.database.growth).toBe(10 * GiB);
    expect(d.tables.results.growth).toBe(4 * GiB);
    expect(d.tables.other.bytes).toBe(40 * GiB);
    expect(d.weeksToFull).toBeCloseTo(5);
  });
});

describe('alertsDue', () => {
  it('asks for each kind only when its limit is passed', () => {
    const health = {
      settings: SETTINGS,
      provider: { lastCreditRefusalAt: new Date(NOW - 10 * 60_000).toISOString(), daysLeft: 2 },
      runs: {
        rows: [{ late: true, status: 'running' }],
        summary: { tasks: { waitingOverAnHour: 1001 } },
      },
      database: { share: 0.8 },
    };
    expect(alertsDue(health, NOW)).toEqual([
      'credits',
      'low_credits',
      'late_run',
      'backlog',
      'disk',
    ]);
    const calm = {
      settings: SETTINGS,
      provider: { lastCreditRefusalAt: new Date(NOW - 2 * 3600_000).toISOString(), daysLeft: 4 },
      runs: {
        rows: [{ late: false, status: 'done' }],
        summary: { tasks: { waitingOverAnHour: 1000 } },
      },
      database: { share: 0.79 },
    };
    expect(alertsDue(calm, NOW)).toEqual([]);
  });
});

describe('alertRecipients', () => {
  it('prefers its own list, else the health report’s', () => {
    expect(alertRecipients({ HEALTH_REPORT_RECIPIENTS: 'a@x.test' })).toEqual(['a@x.test']);
    expect(
      alertRecipients({
        TRACKING_ALERT_RECIPIENTS: 'b@x.test, c@x.test,b@x.test',
        HEALTH_REPORT_RECIPIENTS: 'a@x.test',
      }),
    ).toEqual(['b@x.test', 'c@x.test']);
    expect(alertRecipients({})).toEqual([]);
  });

  it('takes the list staff saved first (00636), else the server’s', () => {
    const env = { TRACKING_ALERT_RECIPIENTS: 'b@x.test' };
    expect(alertRecipients(env, [' ops@x.test', 'cto@x.test', 'ops@x.test'])).toEqual([
      'ops@x.test',
      'cto@x.test',
    ]);
    expect(alertRecipients(env, [])).toEqual(['b@x.test']);
    expect(alertRecipients(env, null)).toEqual(['b@x.test']);
  });
});

describe('alertLines', () => {
  it('says "scraping provider", not the provider', () => {
    const lines = alertLines(['credits'], {
      settings: SETTINGS,
      provider: {
        today: { refusedCredits: 12 },
        lastCreditRefusalAt: 'x',
        lastBalance: { balance: 2 },
      },
    });
    expect(lines[0]).toMatch(/scraping provider/);
  });
});

describe('sendTrackingAlerts', () => {
  const health = {
    settings: SETTINGS,
    provider: {
      today: { refusedCredits: 3 },
      lastCreditRefusalAt: new Date(NOW).toISOString(),
      lastBalance: null,
      daysLeft: null,
    },
    runs: null,
    database: null,
  };

  it('sends nothing without recipients', async () => {
    expect(await sendTrackingAlerts(NOW, { health })).toEqual([]);
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });

  it('claims the kind, then e-mails it', async () => {
    process.env.TRACKING_ALERT_RECIPIENTS = 'staff@x.test';
    mail.sendEmail.mockResolvedValue(true);
    expect(await sendTrackingAlerts(NOW, { health })).toEqual(['credits']);
    expect(db.upserts[0]).toEqual({
      table: 'tracking_alert_sends',
      rows: [{ kind: 'credits', last_sent_at: new Date(NOW).toISOString() }],
    });
    expect(mail.sendEmail.mock.calls[0][0]).toMatchObject({ to: ['staff@x.test'] });
  });

  it('e-mails the list saved on the page over the server’s', async () => {
    process.env.TRACKING_ALERT_RECIPIENTS = 'staff@x.test';
    db.tables.tracking_alert_settings = [{ ...SETTINGS, alert_recipients: ['ops@x.test'] }];
    mail.sendEmail.mockResolvedValue(true);
    expect(await sendTrackingAlerts(NOW, { health })).toEqual(['credits']);
    expect(mail.sendEmail.mock.calls[0][0]).toMatchObject({ to: ['ops@x.test'] });
  });

  it('sends with only the saved list, no server list', async () => {
    db.tables.tracking_alert_settings = [{ ...SETTINGS, alert_recipients: ['ops@x.test'] }];
    mail.sendEmail.mockResolvedValue(true);
    expect(await sendTrackingAlerts(NOW, { health })).toEqual(['credits']);
  });

  it('waits an hour before sending the same kind again', async () => {
    process.env.TRACKING_ALERT_RECIPIENTS = 'staff@x.test';
    db.tables.tracking_alert_sends = [
      { kind: 'credits', last_sent_at: new Date(NOW - 30 * 60_000).toISOString() },
    ];
    expect(await sendTrackingAlerts(NOW, { health })).toEqual([]);
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });

  const late = {
    settings: SETTINGS,
    provider: null,
    runs: {
      rows: [{ name: 'Acme', status: 'not_started', late: false }],
      summary: { tasks: { waitingOverAnHour: 0 } },
    },
    database: null,
  };

  it('tells a late run at most every 8 hours (owner, 2026-12-17)', async () => {
    process.env.TRACKING_ALERT_RECIPIENTS = 'staff@x.test';
    mail.sendEmail.mockResolvedValue(true);
    db.tables.tracking_alert_sends = [
      { kind: 'late_run', last_sent_at: new Date(NOW - 7 * 3600_000).toISOString() },
    ];
    expect(await sendTrackingAlerts(NOW, { health: late })).toEqual([]);
    db.tables.tracking_alert_sends = [
      { kind: 'late_run', last_sent_at: new Date(NOW - 8 * 3600_000).toISOString() },
    ];
    expect(await sendTrackingAlerts(NOW, { health: late })).toEqual(['late_run']);
    expect(mail.sendEmail.mock.calls[0][0].html).toContain('at most every 8 hours');
  });
});

describe('dueBrands', () => {
  it('leaves out the brands the daily run skips on purpose', async () => {
    const brand = (id, extra = {}) => ({
      id,
      organization_id: 'o1',
      is_active: true,
      is_demo: false,
      staff_stopped_at: null,
      ...extra,
    });
    const eligible = vi.fn(async (b) => b.id !== 'no-plan');
    const due = await dueBrands(
      [
        brand('ok'),
        brand('paused', { is_active: false }),
        brand('demo', { is_demo: true }),
        brand('stopped', { staff_stopped_at: '2026-12-10T00:00:00Z' }),
        brand('no-plan'),
      ],
      eligible,
    );
    expect(due.map((b) => b.id)).toEqual(['ok']);
    // Each workspace's plan is read once for the pass.
    expect(eligible.mock.calls.every(([, plans]) => plans === eligible.mock.calls[0][1])).toBe(
      true,
    );
  });
});
