// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Reply = { count?: number; data?: unknown; error?: { message: string } | null };
const db = vi.hoisted(() => ({
  replies: {} as Record<string, Reply>,
  filters: [] as string[],
}));
const mocks = vi.hoisted(() => ({
  facts: vi.fn(),
  integrations: vi.fn(),
  prefs: vi.fn(),
  plan: vi.fn(),
}));

function client(who: string) {
  return {
    from(table: string) {
      const reply = { count: 0, data: null, error: null, ...db.replies[table] };
      const query: Record<string, unknown> = {
        maybeSingle: async () => reply,
        then: (ok: (r: Reply) => unknown, no: (e: unknown) => unknown) =>
          Promise.resolve(reply).then(ok, no),
      };
      for (const method of ['select', 'neq', 'is', 'not']) query[method] = () => query;
      query.eq = (column: string, value: string) => {
        db.filters.push(`${who}:${table}.${column}=${value}`);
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

import { getGuideSetup } from './guide-setup';

const NOTHING = { firstVisit: false, gsc: false, ga: false, catalogSynced: false, audits: 0 };

beforeEach(() => {
  db.replies = {
    brands: { data: { organization_id: 'org1', content_rules: null } },
    profiles: { count: 1 },
  };
  db.filters = [];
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
    db.replies.invitations = { count: 1 };
    db.replies.keyword_imports = { count: 1 };
    db.replies.brand_cms_connections = { count: 1 };
    db.replies.ai_bot_connections = { count: 1 };
    mocks.integrations.mockResolvedValue(new Map([['slack', { connected: true }]]));
    const state = await getGuideSetup('b1');
    expect(new Set(state?.done)).toEqual(
      new Set(['snippet', 'gsc', 'audit', 'rules', 'team', 'keywords', 'cms', 'bots', 'alerts']),
    );
  });

  it("reads nothing with the service role for a brand the person can't see", async () => {
    db.replies.brands = { data: null };
    expect(await getGuideSetup('b1')).toBeNull();
    expect(db.filters.some((f) => f.startsWith('admin:'))).toBe(false);
  });

  it("counts only the brand's own workspace with the service role", async () => {
    await getGuideSetup('b1');
    expect(db.filters.filter((f) => f.startsWith('admin:') && f.includes('organization'))).toEqual([
      'admin:profiles.organization_id=org1',
      'admin:invitations.organization_id=org1',
    ]);
  });

  it('locks the bot logs on a plan without them, and one failed read hides nothing else', async () => {
    mocks.plan.mockResolvedValue({ limits: { maxBotEventsPerMonth: 0 } });
    mocks.facts.mockResolvedValue({ ...NOTHING, ga: true });
    db.replies.keyword_imports = { error: { message: 'down' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await getGuideSetup('b1')).toEqual({ done: ['ga'], locked: ['bots'] });
  });
});
