// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import { PLANS } from '@/config/plans';

/**
 * Playbooks' reads and writes (00584): the brand's playbook worked out from
 * its data through the session, a goal started once and switched after, a
 * step given only to a person of the brand's workspace, skipped, or its
 * report opened. Every write checks the plan first.
 */

const h = vi.hoisted(() => ({
  db: null as FakeSupabase | null,
  user: 'user-1' as string | null,
  usage: { brand_active: 40, account_locations: 142 } as Record<string, number> | null,
  facts: null as Record<string, unknown> | null,
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () =>
    Object.assign(h.db!, {
      auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) },
    }),
}));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => h.db! }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn(async () => {}) }));
vi.mock('@/lib/brand-access', () => ({
  canAccessBrand: vi.fn(async (userId: string) => userId === 'user-1'),
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: async () => PLANS.growth }));
vi.mock('@/lib/prompt-usage-summary', () => ({
  fetchPromptUsageRow: async () => h.usage,
}));
vi.mock('@/lib/actions/getting-started', () => ({
  getGettingStartedFacts: async () => h.facts,
}));
vi.mock('@/lib/posthog-server', () => ({ capturePostHog: vi.fn(async () => ({})) }));

const { createFakeSupabase } = await import('@/lib/chat/testing/fake-supabase');
const { assertWritable } = await import('@/lib/subscription-guard');
const { canAccessBrand } = await import('@/lib/brand-access');
const { capturePostHog } = await import('@/lib/posthog-server');
const {
  assignPlaybookStep,
  getPlaybook,
  markPlaybookStepOpened,
  recordPlaybookProgress,
  skipPlaybookStep,
  startPlaybook,
} = await import('./playbooks');

const BRAND = 'brand-1';
const ORG = 'org-1';

let errorLog: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  h.db = createFakeSupabase();
  h.user = 'user-1';
  h.usage = { brand_active: 40, account_locations: 142 };
  h.facts = {
    catalogSynced: true,
    firstVisit: false,
    gsc: true,
    ga: false,
    competitors: 8,
    topicPrompts: [],
    kpiSetupAt: null,
    startedAt: null,
    records: { shopping: 'opened' },
    recordedAt: { shopping: '2026-12-05T10:00:00Z' },
  };
  h.db.tables.brands = [
    {
      id: BRAND,
      organization_id: ORG,
      site_type: null,
      industry: null,
      shopping_mode_enabled: true,
    },
  ];
  h.db.tables.profiles = [
    { id: 'user-1', organization_id: ORG },
    { id: 'stranger', organization_id: 'org-2' },
  ];
  h.db.tables.brand_playbooks = [];
  h.db.tables.brand_playbook_steps = [];
  h.db.tables.prompt_results = [{ brand_id: BRAND, created_at: '2026-12-04T08:00:00Z' }];
  h.db.tables.integration_connections = [];
  h.db.tables.content_drafts = [
    {
      brand_id: BRAND,
      method: 'optimize',
      page_type: 'product_page',
      status: 'published',
      updated_at: '2026-12-06T00:00:00Z',
    },
    {
      brand_id: BRAND,
      method: 'optimize',
      page_type: 'product_page',
      status: 'draft',
      updated_at: '2026-12-06T00:00:00Z',
    },
    {
      brand_id: BRAND,
      method: 'optimize',
      page_type: 'product_page',
      status: 'ready',
      updated_at: '2026-11-01T00:00:00Z',
    },
  ];
  h.db.tables.prompt_volumes = [];
  h.db.tables.site_audits = [];
  h.db.tables.chat_agent_runs = [];
  vi.mocked(assertWritable).mockClear();
  vi.mocked(capturePostHog).mockClear();
  errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => errorLog.mockRestore());

const stepOf = (pb: Awaited<ReturnType<typeof getPlaybook>>, key: string) =>
  pb!.phases.flatMap((p) => p.steps).find((s) => s.key === key)!;

describe('getPlaybook', () => {
  it("shows a store its type's first goal before a start with no demand read, from its data", async () => {
    const pb = await getPlaybook(BRAND);
    expect([pb?.type, pb?.option.key, pb?.started]).toEqual(['ecommerce', 'shelf', false]);
    expect(stepOf(pb, 'feed').state).toBe('done');
    expect(stepOf(pb, 'google').state).toBe('open');
    expect(stepOf(pb, 'see_shelf').state).toBe('done');
    expect(stepOf(pb, 'prompts').progress).toEqual({ value: 142, target: 200 });
    // Nothing counts as done since a start that hasn't happened.
    expect(stepOf(pb, 'shelf_product_pages').progress).toEqual({ value: 0, target: 5 });
  });

  it('counts the drafts made ready since the start, with its records', async () => {
    h.db!.tables.brand_playbooks = [
      {
        brand_id: BRAND,
        option: 'shelf',
        started_at: '2026-12-04T09:00:00Z',
        baseline: { prompts: 30 },
      },
    ];
    h.db!.tables.brand_playbook_steps = [
      { brand_id: BRAND, step: 'google', assignee_id: 'user-1', skipped_at: null, opened_at: null },
    ];
    const pb = await getPlaybook(BRAND);
    expect(pb?.started).toBe(true);
    expect(stepOf(pb, 'shelf_product_pages').progress).toEqual({ value: 1, target: 5 });
    expect(stepOf(pb, 'google').assigneeId).toBe('user-1');
    // What was done since the start, measured: prompts then and now, the drafts made ready since.
    expect(pb?.results).toEqual({
      promptsAtStart: 30,
      promptsNow: 40,
      pages: 1,
      agentRuns: 0,
      audits: 0,
    });
  });

  it('has no results before a start', async () => {
    expect((await getPlaybook(BRAND))?.results).toBeNull();
  });

  it("recommends the goal its prompts' AI searches ask for most, and shows it before a start", async () => {
    const volume = (intent: string, est: number, brand = BRAND, active = true) => ({
      intent,
      est_ai_volume: est,
      prompts: { is_active: active, prompt_sets: { brand_id: brand } },
    });
    h.db!.tables.prompt_volumes = [
      volume('comparison', 400),
      volume('vs-review', 200),
      volume('best-top', 100),
      volume('how-to', 50),
      volume('what-is', 50),
      // Another brand's, and a paused prompt's, don't count.
      volume('best-top', 9000, 'brand-2'),
      volume('best-top', 9000, BRAND, false),
    ];
    const pb = await getPlaybook(BRAND);
    expect(pb?.recommendation).toEqual({ option: 'rival', share: 600 / 800 });
    expect([pb?.option.key, pb?.started]).toEqual(['rival', false]);
    // Once started, the goal picked shows, the recommendation beside it.
    h.db!.tables.brand_playbooks = [
      { brand_id: BRAND, option: 'shelf', started_at: '2026-12-04T09:00:00Z', baseline: {} },
    ];
    const started = await getPlaybook(BRAND);
    expect([started?.option.key, started?.recommendation.option]).toEqual(['shelf', 'rival']);
  });

  it("is null for a brand the caller can't see", async () => {
    h.db!.tables.brands = [];
    expect(await getPlaybook(BRAND)).toBeNull();
  });

  it('still answers when a side read fails', async () => {
    h.db!.failures.content_drafts = { message: 'down' };
    h.db!.tables.brand_playbooks = [
      { brand_id: BRAND, option: 'shelf', started_at: '2026-12-04T09:00:00Z', baseline: {} },
    ];
    const pb = await getPlaybook(BRAND);
    expect(stepOf(pb, 'shelf_product_pages').progress?.value).toBe(0);
    expect(errorLog).toHaveBeenCalled();
  });
});

describe('startPlaybook', () => {
  it('starts once with the prompts tracked then, and switches the goal only after', async () => {
    expect(await startPlaybook(BRAND, 'shelf')).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbooks).toEqual([
      expect.objectContaining({
        brand_id: BRAND,
        option: 'shelf',
        started_by: 'user-1',
        baseline: { prompts: 40 },
      }),
    ]);
    h.usage = { brand_active: 90, account_locations: 200 };
    expect(await startPlaybook(BRAND, 'rival')).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbooks).toEqual([
      expect.objectContaining({ option: 'rival', baseline: { prompts: 40 } }),
    ]);
    expect(assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
  });

  it('refuses an option of another type', async () => {
    expect(await startPlaybook(BRAND, 'compare')).toEqual({ ok: false, failure: 'option' });
    expect(h.db!.tables.brand_playbooks).toEqual([]);
  });
});

describe('the playbook events', () => {
  it('sends playbook_started once, on the first start only', async () => {
    await startPlaybook(BRAND, 'shelf');
    await startPlaybook(BRAND, 'rival');
    expect(capturePostHog).toHaveBeenCalledTimes(1);
    expect(capturePostHog).toHaveBeenCalledWith(
      'playbook_started',
      'user-1',
      { brand_id: BRAND, site_type: 'ecommerce', option: 'shelf', prompts: 40 },
      {
        uuid: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
      },
    );
  });

  it('records each step done once and sends its playbook_step_done', async () => {
    h.db!.tables.brand_playbooks = [
      { brand_id: BRAND, option: 'shelf', started_at: '2026-12-04T09:00:00Z', baseline: {} },
    ];
    h.db!.tables.brand_playbook_steps = [
      { brand_id: BRAND, step: 'feed', assignee_id: 'user-1', skipped_at: null, opened_at: null },
    ];
    const done = (await getPlaybook(BRAND))!.phases
      .flatMap((p) => p.steps)
      .filter((st) => st.state === 'done')
      .map((st) => st.key);
    expect(done).toEqual(expect.arrayContaining(['feed', 'see_shelf']));
    const first = await recordPlaybookProgress(BRAND);
    expect(assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
    expect(first).toBe(done.length);
    const steps = Object.fromEntries(
      h.db!.tables.brand_playbook_steps.map((r) => [r.step as string, r]),
    );
    // Given to a person before: the record keeps its person.
    expect(steps.feed).toMatchObject({ assignee_id: 'user-1', done_at: expect.any(String) });
    for (const key of done) expect(steps[key], key).toMatchObject({ done_at: expect.any(String) });
    expect(
      vi.mocked(capturePostHog).mock.calls.map((c) => [c[0], (c[2] as { step: string }).step]),
    ).toEqual(done.map((key) => ['playbook_step_done', key]));
    expect(capturePostHog).toHaveBeenCalledWith(
      'playbook_step_done',
      'user-1',
      expect.objectContaining({
        step: 'feed',
        option: 'shelf',
        phase: 'setup',
        owner: 'tech',
        site_type: 'ecommerce',
      }),
      { uuid: expect.any(String) },
    );
    // A second visit has nothing new.
    vi.mocked(capturePostHog).mockClear();
    expect(await recordPlaybookProgress(BRAND)).toBe(0);
    expect(capturePostHog).not.toHaveBeenCalled();
  });

  it('records nothing before a start', async () => {
    expect(await recordPlaybookProgress(BRAND)).toBe(0);
    expect(h.db!.tables.brand_playbook_steps).toEqual([]);
    expect(capturePostHog).not.toHaveBeenCalled();
  });
});

describe('a step record', () => {
  it('gives a step only to a person who can see the brand', async () => {
    expect(await assignPlaybookStep(BRAND, 'google', 'stranger')).toEqual({
      ok: false,
      failure: 'person',
    });
    expect(await assignPlaybookStep(BRAND, 'google', 'user-1')).toEqual({ ok: true });
    expect(canAccessBrand).toHaveBeenLastCalledWith('user-1', BRAND, ORG);
    expect(await assignPlaybookStep(BRAND, 'google', null)).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbook_steps).toEqual([
      expect.objectContaining({ brand_id: BRAND, step: 'google', assignee_id: null }),
    ]);
  });

  it('skips, brings back and opens a known step only', async () => {
    expect(await skipPlaybookStep(BRAND, 'no_such_step', true)).toEqual({
      ok: false,
      failure: 'step',
    });
    expect(await skipPlaybookStep(BRAND, 'google', true)).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbook_steps[0]?.skipped_at).toEqual(expect.any(String));
    expect(await skipPlaybookStep(BRAND, 'google', false)).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbook_steps[0]?.skipped_at).toBeNull();
    expect(await markPlaybookStepOpened(BRAND, 'shelf_measure')).toEqual({ ok: true });
    expect(h.db!.tables.brand_playbook_steps).toContainEqual(
      expect.objectContaining({ step: 'shelf_measure', opened_at: expect.any(String) }),
    );
  });

  it('answers a failed write as a value', async () => {
    h.db!.failures.brand_playbook_steps = { message: 'denied' };
    expect(await skipPlaybookStep(BRAND, 'google', true)).toEqual({ ok: false, failure: 'failed' });
  });
});
