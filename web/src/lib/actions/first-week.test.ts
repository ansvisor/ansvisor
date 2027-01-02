// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Reply = { count?: number | null; data?: unknown; error?: { message: string } | null };
const db = vi.hoisted(() => ({
  replies: {} as Record<string, Reply>,
  asked: [] as string[],
  upsert: vi.fn(),
}));
const mocks = vi.hoisted(() => ({ facts: vi.fn(), writable: vi.fn(), room: vi.fn() }));

function client(who: string) {
  return {
    from(table: string) {
      let name = table;
      const reply = () => ({ count: 0, data: null, error: null, ...db.replies[name] });
      const query: Record<string, unknown> = {
        maybeSingle: async () => reply(),
        upsert: db.upsert,
        then: (ok: (r: Reply) => unknown) => Promise.resolve(reply()).then(ok),
      };
      query.select = () => query;
      query.in = () => query;
      query.eq = (column: string, value: string) => {
        db.asked.push(`${who}:${table}.${column}=${value}`);
        if (column === 'method') name = `${table}:${value}`;
        return query;
      };
      return query;
    },
  };
}
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client('person') }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: client('admin') }));
vi.mock('@/lib/actions/getting-started', () => ({ getGettingStartedFacts: mocks.facts }));
vi.mock('@/lib/actions/prompt', () => ({ getPromptCapacity: mocks.room }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: mocks.writable }));

import { getFirstWeek, markFirstWeekStep } from './first-week';

const FACTS = {
  audits: 0,
  gsc: false,
  ga: false,
  firstVisit: false,
  sellsOnline: false,
  catalogSynced: false,
  records: {},
};

beforeEach(() => {
  db.replies = {
    brands: { data: { organization_id: 'org1' } },
    profiles: { count: 1 },
  };
  db.asked = [];
  db.upsert.mockReset().mockResolvedValue({ error: null });
  mocks.facts.mockReset().mockResolvedValue(FACTS);
  mocks.room.mockReset().mockResolvedValue({ maxPrompts: 250, used: 0 });
  mocks.writable.mockReset().mockResolvedValue(undefined);
});

describe('getFirstWeek', () => {
  it('has nothing done for a new brand with one person', async () => {
    expect(await getFirstWeek('b1')).toEqual({
      tracked: 0,
      goal: 50,
      keywords: false,
      explored: false,
      optimized: false,
      created: false,
      faq: false,
      audited: false,
      gsc: false,
      ga: false,
      visits: false,
      catalog: true,
      team: false,
      marked: [],
    });
  });

  it('reads what the brand has, and a part that failed as not done', async () => {
    mocks.facts.mockResolvedValue({
      ...FACTS,
      audits: 1,
      sellsOnline: true,
      records: { first_week_tracked: 'done', prompts_guide_gsc: 'skipped' },
    });
    db.replies.prompts = { count: 25 };
    db.replies['content_drafts:optimize'] = { count: 1 };
    db.replies.faq_sets = { count: null, error: { message: 'down' } };
    db.replies.invitations = { count: 1 };
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await getFirstWeek('b1')).toMatchObject({
      tracked: 25,
      optimized: true,
      created: false,
      faq: false,
      audited: true,
      catalog: false,
      team: true,
      marked: ['tracked'],
    });
    log.mockRestore();
  });

  it('counts up to what the plan leaves the brand, and to 50 with no limit or none read', async () => {
    mocks.room.mockResolvedValue({ maxPrompts: 50, used: 20 });
    expect(await getFirstWeek('b1')).toMatchObject({ goal: 30 });
    mocks.room.mockResolvedValue({ maxPrompts: -1, used: 0 });
    expect(await getFirstWeek('b1')).toMatchObject({ goal: 50 });
    mocks.room.mockRejectedValue(new Error('down'));
    expect(await getFirstWeek('b1')).toMatchObject({ goal: 50 });
  });

  it("reads nothing with the service role for a brand the person can't see", async () => {
    db.replies.brands = { data: null };
    expect(await getFirstWeek('b1')).toBeNull();
    expect(db.asked.filter((each) => each.startsWith('admin:'))).toEqual([]);
  });

  it("holds the service role to the brand and its own workspace's people", async () => {
    await getFirstWeek('b1');
    const admin = db.asked.filter((each) => each.startsWith('admin:'));
    expect(admin).toContain('admin:faq_sets.brand_id=b1');
    expect(admin).toContain('admin:profiles.organization_id=org1');
    expect(admin).toContain('admin:invitations.organization_id=org1');
  });
});

describe('markFirstWeekStep', () => {
  it("keeps no mark of a person's own steps for the team", async () => {
    for (const step of ['chat', 'menu'])
      expect(await markFirstWeekStep('b1', step, 'done')).toEqual({ ok: false });
    expect(db.upsert).not.toHaveBeenCalled();
  });

  it('keeps a step gone through or skipped, for the brand', async () => {
    expect(await markFirstWeekStep('b1', 'overview', 'done')).toEqual({ ok: true });
    expect(mocks.writable).toHaveBeenCalledWith({ brandId: 'b1' });
    expect(db.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ brand_id: 'b1', step: 'first_week_overview', state: 'done' }),
      { onConflict: 'brand_id,step' },
    );
  });

  it("refuses a step the brand's data decides", async () => {
    expect(await markFirstWeekStep('b1', 'audit', 'done')).toEqual({ ok: false });
    expect(await markFirstWeekStep('b1', 'nonsense', 'done')).toEqual({ ok: false });
    expect(db.upsert).not.toHaveBeenCalled();
  });
});
