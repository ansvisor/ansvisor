import { afterEach, describe, expect, it, vi } from 'vitest';

// Google Ads (and Microsoft) live, as before the ChatGPT-only launch
// (config/ads.js ADS_LIVE_CHANNELS), for the tests of what they do; a test
// of the launch's switched-off paths sets LIVE to ['chatgpt'] (onlyChatGpt).
const LIVE = vi.hoisted(() => ['chatgpt', 'google', 'microsoft']);
const onlyChatGpt = () => LIVE.splice(1);
const allLive = () => LIVE.splice(0, LIVE.length, 'chatgpt', 'google', 'microsoft');
vi.mock('../../config/ads.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    ADS_LIVE_CHANNELS: LIVE,
    adsChannelLive: (channel, live = LIVE) => actual.adsChannelLive(channel, live),
    googleAdsLive: (live = LIVE) => actual.googleAdsLive(live),
  };
});

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const {
  AdsSyncError,
  addDays,
  campaignDayRow,
  dayIn,
  readSyncAccounts,
  runAdsSync,
  syncAccount,
  syncWindows,
  writeCampaignDays,
  writeSearchTermDays,
} = await import('./sync.js');

/**
 * The ad accounts' daily sync (Ads Phase 1, lib/ads/sync.js): the windows,
 * the upserts and what an account becomes when its platform fails.
 */

/** A Supabase stand-in that records every call and answers `answers[table]`. */
function fakeDb(answers = {}) {
  const calls = [];
  const db = {
    calls,
    from(table) {
      const call = { table, ops: [] };
      calls.push(call);
      const chain = new Proxy(
        {},
        {
          get(_, op) {
            if (op === 'then') {
              const answer = answers[table] ?? { data: null, error: null };
              return (resolve) => resolve(typeof answer === 'function' ? answer(call) : answer);
            }
            return (...args) => {
              call.ops.push([op, ...args]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  };
  return db;
}

const NOW = new Date('2026-11-22T10:00:00Z');

describe('dayIn / addDays', () => {
  it("reads the day in the account's time zone, UTC when unknown", () => {
    const late = new Date('2026-11-22T23:30:00Z');
    expect(dayIn(late, 'Europe/Istanbul')).toBe('2026-11-23');
    expect(dayIn(late, 'America/Los_Angeles')).toBe('2026-11-22');
    expect(dayIn(late, 'Not/AZone')).toBe('2026-11-22');
    expect(dayIn(late, null)).toBe('2026-11-22');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('syncWindows', () => {
  it('reads 90 days in 7-day chunks on the first sync, ending yesterday', () => {
    const windows = syncWindows({ now: NOW });
    expect(windows[0]).toEqual({ since: '2026-08-24', until: '2026-08-30' });
    expect(windows.at(-1).until).toBe('2026-11-21');
    expect(windows).toHaveLength(13);
    const days = windows.reduce(
      (n, w) => n + (Date.parse(w.until) - Date.parse(w.since)) / 86_400_000 + 1,
      0,
    );
    expect(days).toBe(90);
  });

  it('reads the last 30 days again on later runs', () => {
    const windows = syncWindows({ now: NOW, syncedThrough: '2026-11-20' });
    expect(windows[0].since).toBe('2026-10-23');
    expect(windows.at(-1).until).toBe('2026-11-21');
    expect(windows).toHaveLength(5);
  });

  it('goes on from synced_through after a cut-short first sync, never past 90 days', () => {
    expect(syncWindows({ now: NOW, syncedThrough: '2026-09-06' })[0].since).toBe('2026-09-07');
    expect(syncWindows({ now: NOW, syncedThrough: '2025-01-01' })[0].since).toBe('2026-08-24');
  });
});

describe('campaignDayRow / writeCampaignDays', () => {
  it('keeps clean numbers and refuses a row without a campaign or a day', () => {
    expect(
      campaignDayRow(
        'acc',
        {
          campaignId: 'c1',
          day: '2026-11-20',
          impressions: '12',
          clicks: -3,
          costMicros: 1_500_000.4,
          conversions: 1.236,
        },
        'T',
      ),
    ).toMatchObject({ impressions: 12, clicks: 0, cost_micros: 1_500_000, conversions: 1.24 });
    expect(campaignDayRow('acc', { day: '2026-11-20' }, 'T')).toBeNull();
    expect(campaignDayRow('acc', { campaignId: 'c1', day: 'Nov 20' }, 'T')).toBeNull();
  });

  it('upserts on (account, campaign, day), the last copy of a repeated day winning', async () => {
    const db = fakeDb();
    const written = await writeCampaignDays(
      'acc',
      [
        { campaignId: 'c1', day: '2026-11-20', clicks: 1 },
        { campaignId: 'c1', day: '2026-11-20', clicks: 2 },
        { campaignId: 'c2', day: '2026-11-20', clicks: 3 },
      ],
      { db },
    );
    expect(written).toBe(2);
    const [, rows, options] = db.calls[0].ops.find(([op]) => op === 'upsert');
    expect(rows.map((r) => r.clicks)).toEqual([2, 3]);
    expect(options).toEqual({ onConflict: 'account_id,campaign_id,day' });
  });
});

describe('readSyncAccounts', () => {
  it('leaves an account synced in the last 12 hours alone, unless it failed', async () => {
    const db = fakeDb({
      ads_accounts: {
        data: [
          {
            id: 'a',
            platform: 'chatgpt',
            status: 'active',
            last_synced_at: '2026-11-22T05:00:00Z',
          },
          {
            id: 'b',
            platform: 'chatgpt',
            status: 'active',
            last_synced_at: '2026-11-21T05:00:00Z',
          },
          { id: 'c', platform: 'google', status: 'error', last_synced_at: '2026-11-22T05:00:00Z' },
          { id: 'd', platform: 'chatgpt', status: 'active', last_synced_at: null },
        ],
        error: null,
      },
    });
    const due = await readSyncAccounts({ db, now: NOW });
    expect(due.map((a) => a.id)).toEqual(['b', 'c', 'd']);
    expect(db.calls[0].ops).toContainEqual(['in', 'status', ['active', 'error']]);
  });

  it('skips Google Ads accounts while Google isn’t live (ChatGPT Ads only)', async () => {
    const rows = [
      { id: 'g', platform: 'google', status: 'active', last_synced_at: null },
      { id: 'c', platform: 'chatgpt', status: 'active', last_synced_at: null },
    ];
    const db = fakeDb({ ads_accounts: { data: rows, error: null } });
    const due = await readSyncAccounts({ db, now: NOW, live: ['chatgpt'] });
    expect(due.map((a) => a.id)).toEqual(['c']);
    onlyChatGpt();
    try {
      const byDefault = await readSyncAccounts({
        db: fakeDb({ ads_accounts: { data: rows, error: null } }),
        now: NOW,
      });
      expect(byDefault.map((a) => a.id)).toEqual(['c']);
    } finally {
      allLive();
    }
  });
});

/** Only tracked brands' accounts (2026-12-12): on a plan, not a demo, not paused. */
describe('readSyncAccounts: which brands', () => {
  afterEach(() => vi.unstubAllEnvs());
  const read = async () => {
    const db = fakeDb({ ads_accounts: { data: [], error: null } });
    await readSyncAccounts({ db, now: NOW });
    return db.calls[0].ops;
  };

  it("on the cloud, never a paused brand's account, nor one off a plan", async () => {
    vi.stubEnv('IS_CLOUD', 'true');
    const ops = await read();
    expect(ops.find(([op]) => op === 'select')[1]).toContain(
      'brands!ads_accounts_brand_id_fkey!inner(is_demo, is_active, organizations!inner(subscription_status))',
    );
    expect(ops).toContainEqual(['eq', 'brands.is_demo', false]);
    expect(ops).toContainEqual(['eq', 'brands.is_active', true]);
    expect(ops).toContainEqual([
      'in',
      'brands.organizations.subscription_status',
      ['active', 'trialing'],
    ]);
  });

  it("self-hosted, never a paused brand's account, with no plan to read", async () => {
    vi.stubEnv('IS_CLOUD', 'false');
    const ops = await read();
    expect(ops.find(([op]) => op === 'select')[1]).toContain(
      'brands!ads_accounts_brand_id_fkey!inner(is_demo, is_active)',
    );
    expect(ops).toContainEqual(['eq', 'brands.is_active', true]);
    expect(ops.filter(([op]) => op === 'in').map(([, column]) => column)).toEqual(['status']);
  });
});

describe('syncAccount', () => {
  const account = () => ({
    id: 'acc',
    platform: 'chatgpt',
    time_zone: 'UTC',
    synced_through: '2026-11-20',
  });
  const updates = (db) =>
    db.calls.filter((c) => c.ops.some(([op]) => op === 'update')).map((c) => c.ops[0][1]);

  it('reads every window, moves synced_through after each and marks the account active', async () => {
    const db = fakeDb();
    const syncer = vi.fn(async ({ window, writeDays }) => {
      await writeDays([{ campaignId: 'c1', day: window.since, clicks: 1 }]);
    });
    const result = await syncAccount(account(), syncer, { db, now: NOW });
    expect(syncer).toHaveBeenCalledTimes(5);
    expect(result).toEqual({ status: 'active', rows: 5 });
    const last = updates(db).at(-1);
    expect(last).toMatchObject({ status: 'active', last_error: null });
    expect(updates(db).some((u) => u.synced_through === '2026-11-21')).toBe(true);
  });

  it("marks the account 'error' with a code, never the upstream text, when its platform fails", async () => {
    const db = fakeDb();
    const syncer = vi.fn(async () => {
      throw new Error('upstream said: secret-body sk-123');
    });
    const result = await syncAccount(account(), syncer, { db, now: NOW });
    expect(result.status).toBe('error');
    const last = updates(db).at(-1);
    expect(last.status).toBe('error');
    expect(last.last_error).toBe('failed');
  });

  it("keeps an AdsSyncError's status and code", async () => {
    const db = fakeDb();
    const syncer = async () => {
      throw new AdsSyncError('key_missing', 'disconnected');
    };
    expect((await syncAccount(account(), syncer, { db, now: NOW })).status).toBe('disconnected');
    expect(updates(db).at(-1)).toMatchObject({
      status: 'disconnected',
      last_error: 'key_missing',
    });
  });

  it('fails a platform with no syncer', async () => {
    const db = fakeDb();
    expect((await syncAccount(account(), undefined, { db, now: NOW })).status).toBe('error');
  });
});

describe('runAdsSync', () => {
  it('syncs each due account with its platform and counts the outcomes', async () => {
    const db = fakeDb({
      ads_accounts: (call) =>
        call.ops.some(([op]) => op === 'select')
          ? {
              data: [
                { id: 'a', platform: 'chatgpt', status: 'active', synced_through: '2026-11-20' },
                { id: 'b', platform: 'google', status: 'active', synced_through: '2026-11-20' },
              ],
              error: null,
            }
          : { data: null, error: null },
    });
    const chatgpt = vi.fn(async () => {});
    const totals = await runAdsSync({ syncers: { chatgpt }, db, now: NOW });
    expect(totals).toMatchObject({ accounts: 2, active: 1, error: 1 });
    expect(chatgpt.mock.calls.every(([arg]) => arg.account.id === 'a')).toBe(true);
  });
});

describe('writeSearchTermDays', () => {
  it('upserts on (account, campaign, term, day) and skips a row without a term', async () => {
    const db = fakeDb();
    const written = await writeSearchTermDays(
      'acc',
      [
        { campaignId: 'c1', searchTerm: 'best crm', day: '2026-11-20', clicks: 2 },
        { campaignId: 'c1', searchTerm: '  ', day: '2026-11-20', clicks: 9 },
      ],
      { db },
    );
    expect(written).toBe(1);
    const [, rows, options] = db.calls[0].ops.find(([op]) => op === 'upsert');
    expect(rows[0]).toMatchObject({ search_term: 'best crm', clicks: 2 });
    expect(options).toEqual({ onConflict: 'account_id,campaign_id,search_term,day' });
  });

  it('adds up one term from two ad groups of the same campaign day', async () => {
    const db = fakeDb();
    const written = await writeSearchTermDays(
      'acc',
      [
        {
          campaignId: 'c1',
          searchTerm: 'best crm',
          day: '2026-11-20',
          impressions: 10,
          clicks: 2,
          costMicros: 1_500_000,
          conversions: 0.5,
        },
        {
          campaignId: 'c1',
          searchTerm: 'best crm',
          day: '2026-11-20',
          impressions: 5,
          clicks: 1,
          costMicros: 700_000,
          conversions: 1.25,
        },
        { campaignId: 'c2', searchTerm: 'best crm', day: '2026-11-20', clicks: 4 },
      ],
      { db },
    );
    expect(written).toBe(2);
    const [, rows] = db.calls[0].ops.find(([op]) => op === 'upsert');
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.campaign_id === 'c1')).toMatchObject({
      impressions: 15,
      clicks: 3,
      cost_micros: 2_200_000,
      conversions: 1.75,
    });
    expect(rows.find((r) => r.campaign_id === 'c2')).toMatchObject({ clicks: 4 });
  });
});
