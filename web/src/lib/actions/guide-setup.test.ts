// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Reply = { count?: number; data?: unknown; error?: { message: string } | null };
const db = vi.hoisted(() => ({
  replies: {} as Record<string, Reply>,
  filters: [] as string[],
  scoped: 0,
  user: null as null | { id: string; factors?: { status: string }[] },
}));
const mocks = vi.hoisted(() => ({
  facts: vi.fn(),
  integrations: vi.fn(),
  prefs: vi.fn(),
  plan: vi.fn(),
}));

function client(who: string) {
  return {
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from(table: string) {
      let reply = { count: 0, data: null, error: null, ...db.replies[table] };
      const query: Record<string, unknown> = {
        maybeSingle: async () => reply,
        then: (ok: (r: Reply) => unknown, no: (e: unknown) => unknown) =>
          Promise.resolve(reply).then(ok, no),
      };
      for (const method of ['select', 'neq', 'is', 'not']) query[method] = () => query;
      query.eq = (column: string, value: string) => {
        db.filters.push(`${who}:${table}.${column}=${value}`);
        // People and invitations with Selected brands, counted apart.
        if (column === 'brand_scope') reply = { ...reply, count: db.scoped };
        return query;
      };
      return query;
    },
  };
}
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client('person') }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: client('admin') }));
vi.mock('@/lib/actions/getting-started', () => ({ getGettingStartedFacts: mocks.facts }));
vi.mock('@/lib/actions/notification-preferences', () => ({
  getNotificationPreferences: mocks.prefs,
}));
vi.mock('@/lib/brand-integrations', () => ({ readBrandIntegrations: mocks.integrations }));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: mocks.plan }));

import { getGuideSetup, getGuideTeam } from './guide-setup';

const NOTHING = { firstVisit: false, gsc: false, ga: false, catalogSynced: false, audits: 0 };

beforeEach(() => {
  db.replies = {
    brands: { data: { organization_id: 'org1', content_rules: null } },
    profiles: { count: 1, data: { role: 'admin', organization_id: 'org1' } },
  };
  db.filters = [];
  db.scoped = 0;
  db.user = { id: 'u1' };
  mocks.facts.mockResolvedValue(NOTHING);
  mocks.integrations.mockResolvedValue(new Map());
  mocks.prefs.mockResolvedValue({ saved: false });
  mocks.plan.mockResolvedValue({ limits: { maxBotEventsPerMonth: 2_000_000 } });
});

describe('getGuideSetup', () => {
  it('has nothing done for a new brand with one person', async () => {
    expect(await getGuideSetup('b1')).toEqual({ done: [], locked: [] });
  });

  it('ticks what the brand has', async () => {
    mocks.facts.mockResolvedValue({ ...NOTHING, firstVisit: true, gsc: true, audits: 2 });
    db.replies.brands = {
      data: {
        organization_id: 'org1',
        content_rules: {
          bannedPhrases: ['cheap'],
          blockedDomains: [],
          allowedDomains: [],
          onlyAllowedDomains: false,
        },
      },
    };
    db.replies.keyword_imports = { count: 1 };
    db.replies.brand_cms_connections = { count: 1 };
    db.replies.ai_bot_connections = { count: 1 };
    mocks.integrations.mockResolvedValue(new Map([['slack', { connected: true }]]));
    const state = await getGuideSetup('b1');
    expect(new Set(state?.done)).toEqual(
      new Set(['snippet', 'gsc', 'audit', 'rules', 'keywords', 'cms', 'bots', 'alerts']),
    );
  });

  it("reads nothing with the service role for a brand the person can't see", async () => {
    db.replies.brands = { data: null };
    expect(await getGuideSetup('b1')).toBeNull();
    expect(db.filters.some((f) => f.startsWith('admin:'))).toBe(false);
  });

  it('locks the bot logs on a plan without them, and one failed read hides nothing else', async () => {
    mocks.plan.mockResolvedValue({ limits: { maxBotEventsPerMonth: 0 } });
    mocks.facts.mockResolvedValue({ ...NOTHING, ga: true });
    db.replies.keyword_imports = { error: { message: 'down' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getGuideSetup('b1')).toEqual({ done: ['ga'], locked: ['bots'] });
  });
});

describe('getGuideTeam', () => {
  it('has nothing done for an admin alone', async () => {
    expect(await getGuideTeam('b1')).toEqual({ done: [], locked: [] });
  });

  it('ticks what is set', async () => {
    db.user = { id: 'u1', factors: [{ status: 'verified' }] };
    db.replies.invitations = { count: 1 };
    db.scoped = 1;
    db.replies.organization_menu_roles = { count: 1 };
    db.replies.chat_settings = {
      data: {
        tool_policies: { 'web.search': 'never' },
        full_auto_for_members: true,
        dont_ask_again: true,
        manager_execute_off: [],
      },
    };
    db.replies.organizations = { data: { ip_allowlist_enabled: true } };
    mocks.integrations.mockResolvedValue(new Map([['slack', { connected: true }]]));
    mocks.prefs.mockResolvedValue({ saved: true });
    const state = await getGuideTeam('b1');
    expect(new Set(state?.done)).toEqual(
      new Set(['invite', 'menu', 'brands', 'slack', 'emails', 'chat', 'twoFactor', 'ip']),
    );
  });

  it("doesn't tick Chat for a row kept for its other choices", async () => {
    db.replies.chat_settings = {
      data: {
        tool_policies: {},
        full_auto_for_members: true,
        dont_ask_again: true,
        manager_execute_off: [],
      },
    };
    expect((await getGuideTeam('b1'))?.done).toEqual([]);
  });

  it('answers only an admin of the brand’s own workspace, and reads only that one', async () => {
    await getGuideTeam('b1');
    const read = db.filters.filter((f) => f.startsWith('admin:') && /organiz|\.id=/.test(f));
    expect(read.length).toBeGreaterThan(0);
    expect(read.every((f) => f.endsWith('=org1'))).toBe(true);

    for (const refused of [
      () => (db.user = null),
      () => (db.replies.profiles = { data: { role: 'manager', organization_id: 'org1' } }),
      () => (db.replies.profiles = { data: { role: 'admin', organization_id: 'org2' } }),
      () => (db.replies.brands = { data: null }),
    ]) {
      db.filters = [];
      db.user = { id: 'u1' };
      refused();
      expect(await getGuideTeam('b1')).toBeNull();
      expect(db.filters.some((f) => f.startsWith('admin:'))).toBe(false);
      db.replies.profiles = { count: 1, data: { role: 'admin', organization_id: 'org1' } };
    }
  });
});
