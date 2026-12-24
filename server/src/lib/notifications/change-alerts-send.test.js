import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A tiny database: each table answers from db.tables, every call is kept in
 * db.calls, the claim (an update with .or) succeeds while db.claimable.
 */
const db = vi.hoisted(() => ({ tables: {}, calls: [], claimable: true, rpc: [] }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    rpc: (name, args) => {
      db.calls.push({ table: name, op: 'rpc', args });
      return Promise.resolve({ data: db.rpc, error: null });
    },
    from: (table) => {
      const call = { table, op: 'select', filters: [] };
      db.calls.push(call);
      const chain = {
        select: () => chain,
        insert: (rows) => {
          call.op = 'insert';
          call.rows = rows;
          return chain;
        },
        update: (patch) => {
          call.op = 'update';
          call.patch = patch;
          return chain;
        },
        eq: (c, v) => (call.filters.push(['eq', c, v]), chain),
        in: (c, v) => (call.filters.push(['in', c, v]), chain),
        gt: (c, v) => (call.filters.push(['gt', c, v]), chain),
        lt: (c, v) => (call.filters.push(['lt', c, v]), chain),
        or: (v) => (call.filters.push(['or', v]), chain),
        then: (resolve) => {
          if (call.op === 'insert') {
            return resolve({ data: call.rows.map((_, i) => ({ id: `a${i}` })), error: null });
          }
          if (call.op === 'update' && call.filters.some(([k]) => k === 'or')) {
            return resolve({ data: db.claimable ? [{ brand_id: 'b1' }] : [], error: null });
          }
          if (call.op === 'update') return resolve({ data: [], error: null });
          return resolve({ data: db.tables[table] ?? [], error: null });
        },
      };
      return chain;
    },
  },
}));
vi.mock('../warehouse-export-worker.js', () => ({
  brandMaxRuns: async () => 1,
  runsByDay: async () =>
    new Map([
      [
        '2026-12-24',
        [{ started_at: '2026-12-24T03:00:00Z', completed_at: '2026-12-24T04:00:00Z' }],
      ],
    ]),
}));
const webhook = vi.hoisted(() => ({ calls: [], sent: 1 }));
vi.mock('../webhook-dispatch.js', () => ({
  dispatchBrandWebhook: async (brandId, payload) => {
    webhook.calls.push({ brandId, payload });
    return { sent: webhook.sent, failed: 0 };
  },
}));
vi.mock('./choices.js', () => ({ activeOrgIds: async (ids) => new Set(ids) }));

const { runChangeAlerts } = await import('./change-alerts-send.js');

const settingsRow = {
  brand_id: 'b1',
  organization_id: 'o1',
  enabled: true,
  visibility_points: 10,
  share_of_voice_points: 5,
  negative_sentiment_points: 10,
  citation_share_points: 5,
  position_places: 1,
  competitors: true,
  min_answers: 30,
  last_checked_day: '2026-12-23',
  brands: {
    id: 'b1',
    name: 'Brand',
    organization_id: 'o1',
    is_demo: false,
    is_active: true,
    tracking_time_zone: null,
    sentiment_enabled: true,
  },
};

const sums = (dayNegative) =>
  ['3d', '7d', 'base_3d', 'base_7d'].map((w) => ({
    subject: 'brand',
    platform: 'gemini',
    time_window: w,
    answers: 100,
    mention_answers: 50,
    citation_answers: 20,
    sum_inv_position: 25,
    position_count: 50,
    total_mentions: 50,
    total_citations: 20,
    negative_count: w === '3d' ? dayNegative : 5,
    sum_position: 100,
    citation_links: 200,
    complete: true,
  }));

const NOW = new Date('2026-12-24T10:00:00Z');

beforeEach(() => {
  db.calls = [];
  db.claimable = true;
  db.tables = {
    brand_change_alert_settings: [settingsRow],
    organizations: [{ id: 'o1', plan: 'enterprise', subscription_status: 'active' }],
    competitors: [],
    brand_change_alerts: [],
  };
  db.rpc = sums(30);
  webhook.calls = [];
  webhook.sent = 1;
});

describe('runChangeAlerts', () => {
  it('claims the brand’s day, keeps the change and sends its webhook', async () => {
    const result = await runChangeAlerts(NOW);
    expect(result).toEqual({ brands: 1, checked: 1, changes: 1, webhooks: 1 });
    const claim = db.calls.find((c) => c.op === 'update' && c.patch.last_checked_day);
    expect(claim.patch).toEqual({ last_checked_day: '2026-12-24' });
    expect(claim.filters).toContainEqual(['eq', 'organization_id', 'o1']);
    const insert = db.calls.find((c) => c.op === 'insert');
    expect(insert.rows).toEqual([
      expect.objectContaining({
        brand_id: 'b1',
        organization_id: 'o1',
        day: '2026-12-24',
        platform: 'gemini',
        competitor_id: null,
        metric: 'negative_sentiment',
        change: 50,
      }),
    ]);
    expect(webhook.calls[0].payload).toMatchObject({
      event: 'change_alert.detected',
      day: '2026-12-24',
    });
    expect(db.calls.some((c) => c.op === 'update' && c.patch.notified_at)).toBe(true);
  });

  it('checks nothing when another run claimed the day first', async () => {
    db.claimable = false;
    const result = await runChangeAlerts(NOW);
    expect(result.checked).toBe(0);
    expect(db.calls.some((c) => c.op === 'rpc')).toBe(false);
  });

  it('keeps nothing when the move was told within the cooldown', async () => {
    db.tables.brand_change_alerts = [
      {
        day: '2026-12-21',
        platform: 'gemini',
        competitor_id: null,
        metric: 'negative_sentiment',
        change: 20,
      },
    ];
    const result = await runChangeAlerts(NOW);
    expect(result).toMatchObject({ checked: 1, changes: 0 });
    expect(db.calls.some((c) => c.op === 'insert')).toBe(false);
    expect(webhook.calls).toEqual([]);
  });

  it('leaves notified_at empty when no webhook took it', async () => {
    webhook.sent = 0;
    await runChangeAlerts(NOW);
    expect(db.calls.some((c) => c.op === 'update' && c.patch.notified_at)).toBe(false);
  });

  it('skips a brand already checked today', async () => {
    db.tables.brand_change_alert_settings = [{ ...settingsRow, last_checked_day: '2026-12-24' }];
    const result = await runChangeAlerts(NOW);
    expect(result).toEqual({ brands: 1, checked: 0, changes: 0, webhooks: 0 });
  });
});
