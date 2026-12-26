// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, getMinimumPlanForFeature, hasFeature } from '@/config/plans';
import { CUSTOM_PLAN_LINES } from '@/components/settings/plan-features';
import { ACTIVITY_ACTIONS, ACTIVITY_AREAS, activityArea } from './actions';

/**
 * The workspace activity log's web writer (00602): an entry becomes one row
 * of workspace_activity_log through the service role, a secret, a person's
 * details or an e-mail never reach it, a failed write never throws, and the
 * page is Enterprise's (and self-host's) while logging runs on every plan.
 */

const inserted: unknown[] = [];
let answer: { error: null | { message: string } } | Error = { error: null };
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      insert: async (row: unknown) => {
        inserted.push([table, row]);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    }),
  },
}));

const {
  SECRET_KEY,
  activityRow,
  detailText,
  recordActivity,
  recordPromptChange,
  safeDetails,
  secretIn,
  sessionActorId,
} = await import('./record');

const ORG = '11111111-1111-4111-8111-111111111111';
const BRAND = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';
const P1 = '44444444-4444-4444-8444-444444444444';
const P2 = '55555555-5555-4555-8555-555555555555';

beforeEach(() => {
  inserted.length = 0;
  answer = { error: null };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('recordActivity', () => {
  it('writes the entry as one row of workspace_activity_log', async () => {
    expect(
      await recordActivity({
        organizationId: ORG,
        brandId: BRAND,
        actorId: USER,
        action: 'brand.settings_saved',
        target: { type: 'brand', id: BRAND },
        details: { fields: ['name', 'region'] },
      }),
    ).toBe(true);
    expect(inserted).toEqual([
      [
        'workspace_activity_log',
        {
          organization_id: ORG,
          brand_id: BRAND,
          actor_id: USER,
          action: 'brand.settings_saved',
          target_type: 'brand',
          target_id: BRAND,
          details: { fields: ['name', 'region'] },
        },
      ],
    ]);
  });

  it('writes a workspace change with no brand, target or details', async () => {
    await recordActivity({ organizationId: ORG, actorId: USER, action: 'team.invite_revoked' });
    expect(inserted[0]).toEqual([
      'workspace_activity_log',
      expect.objectContaining({ brand_id: null, target_type: null, target_id: null, details: {} }),
    ]);
  });

  it('writes nothing without a workspace or for an action it does not know', async () => {
    expect(
      await recordActivity({ organizationId: 'org-1', actorId: USER, action: 'brand.created' }),
    ).toBe(false);
    expect(
      await recordActivity({
        organizationId: ORG,
        actorId: USER,
        action: 'brand.renamed' as never,
      }),
    ).toBe(false);
    expect(inserted).toEqual([]);
  });

  it('never throws: a refused or failed write answers false', async () => {
    answer = { error: { message: 'denied' } };
    expect(
      await recordActivity({ organizationId: ORG, actorId: USER, action: 'brand.created' }),
    ).toBe(false);
    answer = new Error('network');
    expect(
      await recordActivity({ organizationId: ORG, actorId: USER, action: 'brand.created' }),
    ).toBe(false);
  });
});

describe('safe details', () => {
  it('leaves out details with a secret, a person’s details or an e-mail, and keeps the row', () => {
    for (const details of [
      { token: 'x' },
      { site: { client_secret: 'x' } },
      { invitee: { email: 'x' } },
      { fullName: 'x' },
      { text: 'Write to someone@example.com' },
      { header: 'Bearer abc.def' },
      { jwt: 'eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0' },
      { key: 'sk-live-123' },
      { texts: ['ok', 'mail me at a@b.io'] },
      { long: 'x'.repeat(3000) },
    ]) {
      expect(safeDetails(details).details, JSON.stringify(details).slice(0, 40)).toEqual({
        redacted: true,
      });
    }
    expect(safeDetails({ role: 'manager', brands: 3, gone: undefined })).toEqual({
      details: { role: 'manager', brands: 3 },
      redacted: null,
    });
  });

  it('says where the secret sat', () => {
    expect(secretIn({ site: { access_token: 'x' } })).toBe('site.access_token');
    expect(secretIn({ texts: ['a', 'x@y.com'] })).toBe('texts[1]');
    expect(secretIn({ provider: 'webflow' })).toBeNull();
  });

  it('reads the same keys as the table’s check', () => {
    const sql = readFileSync(
      join(__dirname, '../../../../supabase/migrations/00602_workspace_activity_log.sql'),
      'utf8',
    );
    expect(sql).toContain(`@.key like_regex "${SECRET_KEY.source}" flag "i"`);
  });

  it('keeps a text short and on one line', () => {
    expect(detailText('  best   running\nshoes ')).toBe('best running shoes');
    expect(detailText('x'.repeat(300))).toHaveLength(120);
    expect(detailText('   ')).toBeUndefined();
  });

  it('keeps only ids that are ids', () => {
    const built = activityRow({
      organizationId: ORG,
      brandId: 'b1',
      actorId: null,
      action: 'prompt.deleted',
      target: { type: 'prompt', id: 'p1' },
    });
    expect(built).toMatchObject({ ok: true, row: { brand_id: null, target_id: null } });
  });
});

describe('recordPromptChange', () => {
  const change = { organizationId: ORG, brandId: BRAND, actorId: USER };

  it('logs one prompt with its text, several with their count and first texts', async () => {
    await recordPromptChange('added', { ...change, prompts: [{ id: P1, text: 'best desks' }] });
    await recordPromptChange('deleted', {
      ...change,
      prompts: [
        { id: P1, text: 'a' },
        { id: P2, text: 'b' },
      ],
    });
    expect(inserted.map((r) => (r as [string, Record<string, unknown>])[1])).toEqual([
      expect.objectContaining({
        action: 'prompt.added',
        target_type: 'prompt',
        target_id: P1,
        details: { text: 'best desks' },
      }),
      expect.objectContaining({
        action: 'prompt.bulk_deleted',
        target_type: 'prompt',
        target_id: null,
        details: { count: 2, texts: ['a', 'b'] },
      }),
    ]);
  });

  it('keeps what paused or rescheduled prompts changed to', async () => {
    await recordPromptChange('paused', { ...change, prompts: [{ id: P1, text: 'a' }] });
    await recordPromptChange('frequency_changed', {
      ...change,
      prompts: [
        { id: P1, text: 'a' },
        { id: P2, text: 'b' },
      ],
      details: { frequency: 'weekly', day: 3 },
    });
    expect(inserted.map((r) => (r as [string, Record<string, unknown>])[1])).toEqual([
      expect.objectContaining({ action: 'prompt.paused', target_id: P1, details: { text: 'a' } }),
      expect.objectContaining({
        action: 'prompt.bulk_frequency_changed',
        target_id: null,
        details: { frequency: 'weekly', day: 3, count: 2, texts: ['a', 'b'] },
      }),
    ]);
  });

  it('logs nothing for no prompts', async () => {
    expect(await recordPromptChange('added', { ...change, prompts: [] })).toBe(false);
    expect(inserted).toEqual([]);
  });
});

describe('sessionActorId', () => {
  it('reads the signed-in person, or null', async () => {
    const client = (user: { id: string } | null) => ({
      auth: { getUser: async () => ({ data: { user } }) },
    });
    expect(await sessionActorId(client({ id: USER }))).toBe(USER);
    expect(await sessionActorId(client(null))).toBeNull();
    expect(
      await sessionActorId({
        auth: {
          getUser: async () => {
            throw new Error('offline');
          },
        },
      }),
    ).toBeNull();
  });
});

describe('the actions', () => {
  it('fit the table’s check and each belongs to its area', () => {
    for (const action of ACTIVITY_ACTIONS) {
      expect(action).toMatch(/^[a-z][a-z_]{1,39}\.[a-z][a-z_]{1,39}$/);
      expect(ACTIVITY_AREAS[activityArea(action)]).toContain(action);
    }
  });

  it('has an English line for every action', () => {
    const messages = JSON.parse(
      readFileSync(join(__dirname, '../../../messages/en.json'), 'utf8'),
    ) as { settings: { activityLog: { actions: Record<string, Record<string, string>> } } };
    const { actions } = messages.settings.activityLog;
    for (const action of ACTIVITY_ACTIONS) {
      const [area, name] = action.split('.');
      // cms.draft_sent is worded three ways: a draft, published, or several pages.
      expect(actions[area]?.[name], action).toBeTruthy();
    }
  });
});

describe('the page’s plan (owner, 2026-12-10)', () => {
  it('is Enterprise’s, as SSO is, and self-host’s, as white label is', () => {
    expect(hasFeature(PLANS.enterprise, 'audit_log')).toBe(true);
    expect(hasFeature(PLANS.self_hosted, 'audit_log')).toBe(true);
    expect(hasFeature(PLANS.starter, 'audit_log')).toBe(false);
    expect(hasFeature(PLANS.growth, 'audit_log')).toBe(false);
    expect(getMinimumPlanForFeature('audit_log')).toBe('enterprise');
    for (const plan of Object.values(PLANS)) {
      if (hasFeature(plan, 'sso_saml')) expect(hasFeature(plan, 'audit_log')).toBe(true);
    }
  });

  it('is on the Enterprise plan card’s list', () => {
    expect(CUSTOM_PLAN_LINES).toContain('activityLog');
  });

  it('is the same on the API server', async () => {
    // The API server's plain JavaScript module, by a path TypeScript doesn't follow.
    const path = '../../../../server/src/config/plans.js';
    const server = (await import(/* @vite-ignore */ path)) as {
      PLANS: Record<string, { limits: { features: string[] } }>;
    };
    for (const id of ['self_hosted', 'starter', 'growth', 'enterprise'] as const) {
      expect(server.PLANS[id].limits.features.includes('audit_log'), id).toBe(
        hasFeature(PLANS[id], 'audit_log'),
      );
    }
  });
});

describe('the filter by type', () => {
  it('lists every area once', async () => {
    const { ACTIVITY_AREA_GROUPS } = await import('./actions');
    const listed = Object.values(ACTIVITY_AREA_GROUPS).flat();
    expect([...listed].sort()).toEqual(Object.keys(ACTIVITY_AREAS).sort());
  });
});
