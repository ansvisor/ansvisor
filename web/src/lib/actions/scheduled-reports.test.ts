// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Reports › Scheduled's read: as the signed-in person, through their own
 * session (row-level security decides what they see), behind CHAT_AGENTIC.
 * A small in-memory stand-in for the person's client: `eq` and `in` filter,
 * `limit` cuts, everything else is recorded.
 */

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  user: { id: 'u-me' } as { id: string } | null,
  tables: {} as Record<string, Row[]>,
  reads: [] as string[],
  /** A table whose read fails. */
  failing: null as string | null,
}));

function query(table: string) {
  db.reads.push(table);
  let rows = [...(db.tables[table] ?? [])];
  const builder = {
    select: () => builder,
    order: () => builder,
    is: () => builder,
    eq: (column: string, value: unknown) => {
      rows = rows.filter((row) => row[column] === value);
      return builder;
    },
    in: (column: string, values: unknown[]) => {
      rows = rows.filter((row) => values.includes(row[column]));
      return builder;
    },
    limit: (n: number) => {
      rows = rows.slice(0, n);
      return builder;
    },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (
      resolve: (value: { data: Row[] | null; error: { message: string } | null }) => unknown,
    ) =>
      Promise.resolve(
        db.failing === table
          ? { data: null, error: { message: 'boom' } }
          : { data: rows, error: null },
      ).then(resolve),
  };
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from: query,
  }),
}));
// Never the service role: the person's own reads only.
const admin = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: admin }));
const flag = vi.hoisted(() => ({ on: true }));
vi.mock('@/lib/chat/flag', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  chatAgenticEnabled: () => flag.on,
}));

const { getScheduledReports } = await import('./scheduled-reports');

const ORG = 'o1';
const BRAND = '11111111-1111-4111-8111-111111111111';
const REPORT = '33333333-3333-4333-8333-333333333333';
const FRIDAYS = {
  type: 'recurring',
  rrule: 'FREQ=WEEKLY;BYDAY=FR;BYHOUR=16;BYMINUTE=0',
  timezone: 'Europe/Istanbul',
};

beforeEach(() => {
  flag.on = true;
  db.user = { id: 'u-me' };
  db.reads = [];
  db.failing = null;
  db.tables = {
    profiles: [{ id: 'u-me', organization_id: ORG }],
    chat_agents: [
      { id: 'a1', organization_id: ORG, name: 'Weekly Report', status: 'active', version: 1 },
      { id: 'a2', organization_id: ORG, name: 'Win-back', status: 'active', version: 1 },
    ],
    chat_agent_versions: [
      { agent_id: 'a1', version: 1, skill_ids: ['report'], scope: { brand_ids: [BRAND] } },
      { agent_id: 'a2', version: 1, skill_ids: ['winback'], scope: { brand_ids: [BRAND] } },
    ],
    chat_agent_triggers: [
      { agent_id: 'a1', kind: 'schedule', config_json: FRIDAYS, enabled: true },
      { agent_id: 'a2', kind: 'schedule', config_json: FRIDAYS, enabled: true },
    ],
    chat_agent_runs: [
      {
        id: 'run1',
        agent_id: 'a1',
        brand_id: BRAND,
        status: 'done',
        queued_at: '2026-11-27T13:00:00Z',
        finished_at: '2026-11-27T13:04:00Z',
      },
    ],
    chat_activity_log: [
      {
        agent_run_id: 'run1',
        target_type: 'report',
        target_id: REPORT,
        kind: 'change',
        status: 'done',
      },
    ],
    chat_conversations: [],
    reports: [{ id: REPORT, brand_id: BRAND }],
    chat_schedules: [],
    chat_schedule_runs: [],
  };
});

describe('getScheduledReports', () => {
  it("lists the brand's report agents, with the report their last run saved", async () => {
    const read = await getScheduledReports(BRAND);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.rows.map((r) => [r.name, r.active, r.lastReport?.href, r.manageHref])).toEqual([
      ['Weekly Report', true, `/dashboard/reports/${REPORT}`, '/dashboard/agents/a1'],
    ]);
    expect(admin.from).not.toHaveBeenCalled();
  });

  it('links no report the person can’t read, or that is gone', async () => {
    db.tables.reports = [];
    const read = await getScheduledReports(BRAND);
    expect(read.ok && read.rows[0].lastReport).toEqual({ at: '2026-11-27T13:04:00Z', href: null });
  });

  it('reads nothing with the new Chat off, signed out, or for a brand id that isn’t one', async () => {
    flag.on = false;
    expect(await getScheduledReports(BRAND)).toEqual({ ok: false });
    expect(db.reads).not.toContain('chat_agents');
    flag.on = true;
    db.user = null;
    expect(await getScheduledReports(BRAND)).toEqual({ ok: false });
    db.reads = [];
    expect(await getScheduledReports('not-a-uuid')).toEqual({ ok: false });
    expect(db.reads).toEqual([]);
  });

  it('says a failed read failed, and never throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    db.failing = 'chat_agent_versions';
    expect(await getScheduledReports(BRAND)).toEqual({ ok: false });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
