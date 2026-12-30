import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';
import { getPromptVolumes, type VolumeQuota } from '@/lib/actions/volumes';
import { getPromptVisibilitySummaries, type PromptVisibilitySummary } from '@/lib/actions/tracking';
import { planFromOrgRow } from '@/lib/guards/plan-guard';
import { normalizeTags } from '@/lib/prompt-tags';

/**
 * setPromptActive meters resuming like adding (00128): only active prompts
 * count toward the plan, so a paused prompt's locations come back when it is
 * resumed. A refusal comes back as a value and nothing is written; pausing is
 * always allowed. Location edits on a paused prompt aren't metered until then.
 */

let promptRow: { regions: string[]; is_active: boolean } | null;
let usedLocations = 0;
let usageFails = false;
let plan: Plan;
let writes: unknown[] = [];
let promptSetRows: Record<string, unknown>[] = [];
let positionData: Record<string, unknown>[] = [];
let positionsError: string | null = null;
/** The window before, for the trend; the current window's rows when null. */
let previousPositionData: Record<string, unknown>[] | null = null;
/** Null as the RPC returns it for a caller outside the brand's organization. */
let positionsNull = false;
/** The web deployed before 00153: PostgREST can't find the jsonb RPC. */
let jsonRpcMissing = false;
/** The brand read is the organization's demo brand (00380). */
let brandIsDemo = false;
// Tracked Prompts' stored 30 days (00630): what prompt_summaries_30d_read and
// prompt_summaries_live return, and how each was called.
let storedSummaries: Record<string, unknown> | null = null;
let liveSummaryRows: Record<string, unknown>[] = [];
let summaryCalls: { fn: string; args?: Record<string, unknown> }[] = [];
/** The position RPC calls, and whether any asked for a slice. */
let positionCalls: { fn: string; ranged: boolean }[] = [];
/** The brand's organization, as its row embeds it for the Positions column's plan. */
const ORG_ROW = { plan: 'growth', subscription_status: 'active', plan_overrides: null };
/** When set, reading the brand's row fails with it. */
let brandReadError: string | null = null;
/** When set, each heavy read takes a moment, counted while it runs. */
let slowReads: { running: number; most: number } | null = null;
/** The prompts a bulk location change reads, and what it writes back. */
let bulkRows: {
  id: string;
  regions: string[];
  is_active: boolean;
  tags?: string[];
  platforms?: string[];
  waiting_platforms?: string[];
  models?: string[];
}[] = [];
/** Slots in use per platform, as org_platform_slot_usage answers (00564). */
let slotUsageRows: { platform: string; slots: number }[] = [];
const capacity = vi.hoisted(() => ({ settleSlots: vi.fn() }));
vi.mock('@/lib/prompt-capacity', () => capacity);
let appliedLocations: unknown[] = [];
/** Ids whose tag writes RLS turns away: the update matches no row. */
let blockedTagWrites = new Set<string>();
const slowRead = async <T>(read: () => T | Promise<T>): Promise<T> => {
  if (!slowReads) return read();
  const reads = slowReads;
  reads.most = Math.max(reads.most, ++reads.running);
  await new Promise((resolve) => setTimeout(resolve, 2));
  reads.running--;
  return read();
};

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/actions/volumes', () => ({ getPromptVolumes: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ getPromptVisibilitySummaries: vi.fn() }));
let unsteadyAnswer: { data: unknown; error: { code: string; message: string } | null } = {
  data: [],
  error: null,
};
// What the table's first read brings besides the rows (getPromptsPageData).
const extras = vi.hoisted(() => ({
  readBrandImprovingActions: vi.fn(),
  readUnansweredPromptIds: vi.fn(),
  getPromptTableViews: vi.fn(),
}));
vi.mock('@/lib/improving-actions', () => ({
  readBrandImprovingActions: extras.readBrandImprovingActions,
}));
vi.mock('@/lib/prompts-without-answers', () => ({
  readUnansweredPromptIds: extras.readUnansweredPromptIds,
}));
vi.mock('@/lib/actions/prompt-table-views', () => ({
  getPromptTableViews: extras.getPromptTableViews,
}));

vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: vi.fn(async () => plan),
  // The Positions column reads the organization's plan from its brand's row.
  ORG_PLAN_COLUMNS: 'plan, subscription_status, plan_overrides',
  planFromOrgRow: vi.fn(() => plan),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    // The position sums come as one jsonb value (00153), which PostgREST's
    // 1000-row cap doesn't cut; the old row-returning RPC would have been cut.
    rpc: (fn: string, args?: { p_date_to?: string; p_updates?: unknown[] }) => {
      const call = { fn, ranged: false };
      if (fn.startsWith('prompt_position_summaries')) positionCalls.push(call);
      if (fn.startsWith('prompt_summaries_') && fn !== 'prompt_summaries_30d_columns')
        summaryCalls.push({ fn, args });
      const result = () => {
        // A database before 00716: the rows come from the reads it replaces.
        if (fn === 'prompt_summaries_30d_columns' || fn === 'brand_prompts_columns') {
          return {
            data: null,
            error: { code: 'PGRST202', message: 'Could not find the function' },
          };
        }
        if (fn === 'prompt_summaries_30d_read') return { data: storedSummaries, error: null };
        if (fn === 'unsteady_prompts') return unsteadyAnswer;
        if (fn === 'prompt_summaries_live') return { data: liveSummaryRows, error: null };
        if (fn === 'prompt_position_summaries_json' && jsonRpcMissing) {
          return {
            data: null,
            error: { code: 'PGRST202', message: 'Could not find the function' },
          };
        }
        if (fn === 'prompt_position_summaries_json') {
          // Only the window before the current one has an end.
          const rows = (args?.p_date_to && previousPositionData) || positionData;
          if (positionsError) return { data: null, error: { message: positionsError } };
          return { data: positionsNull ? null : rows, error: null };
        }
        if (fn === 'prompt_position_summaries') {
          return { data: positionData.slice(0, 1000), error: null };
        }
        if (fn === 'org_platform_slot_usage') return { data: slotUsageRows, error: null };
        if (fn === 'apply_prompt_locations') {
          appliedLocations.push(args?.p_updates);
          return { data: args?.p_updates?.length ?? 0, error: null };
        }
        return usageFails
          ? { data: null, error: { message: 'rpc failed' } }
          : { data: [{ brand_id: 'b1', locations: usedLocations }], error: null };
      };
      const chain = {
        order: () => chain,
        range: () => {
          call.ranged = true;
          return chain;
        },
        then: (resolve: (value: unknown) => unknown) =>
          fn === 'prompt_position_summaries_json'
            ? slowRead(result).then(resolve)
            : resolve(result()),
      };
      return chain;
    },
    from: (table: string) => ({
      select: () => ({
        in: (column: string, ids: string[]) => {
          // getPromptSets reads the sets' prompts on their own, a page at a time.
          if (table === 'prompts' && column === 'prompt_set_id') {
            const rows = (promptSetRows as { id: string; prompts?: unknown[] }[])
              .filter((set) => ids.includes(set.id))
              .flatMap((set) =>
                (set.prompts ?? []).map((row) => ({
                  ...(row as object),
                  prompt_set_id: set.id,
                })),
              );
            const page = {
              order: () => page,
              range: async (from: number, to: number) => ({
                data: rows.slice(from, to + 1),
                error: null,
              }),
            };
            return page;
          }
          return Promise.resolve({
            data: bulkRows
              .filter((row) => ids.includes(row.id))
              .map((row) => ({
                ...row,
                prompt_sets: { brands: { organization_id: 'org-1' } },
              })),
            error: null,
          });
        },
        eq: () => ({
          order: async () =>
            table === 'prompt_sets'
              ? { data: promptSetRows, error: null }
              : { data: null, error: { message: `unexpected ${table}` } },
          maybeSingle: async () =>
            brandReadError
              ? { data: null, error: { message: brandReadError } }
              : {
                  data: { organization_id: 'org-1', is_demo: brandIsDemo, organizations: ORG_ROW },
                  error: null,
                },
          single: async () =>
            promptRow
              ? {
                  data: { ...promptRow, prompt_sets: { brands: { organization_id: 'org-1' } } },
                  error: null,
                }
              : { data: null, error: { message: 'no rows' } },
        }),
      }),
      update: (payload: Record<string, unknown>) => {
        writes.push(payload);
        return {
          eq: (_column: string, value: string) => ({
            // .select().single() reads the row back; .select('id'), awaited,
            // is how bulkUpdatePromptTags counts what RLS let through.
            select: (columns?: string) => {
              const single = async () => ({
                data: { id: value, ...promptRow, ...payload },
                error: null,
              });
              if (columns !== 'id') return { single };
              return {
                single,
                then: (resolve: (v: unknown) => unknown) =>
                  resolve({
                    data: blockedTagWrites.has(value) ? [] : [{ id: value }],
                    error: null,
                  }),
              };
            },
          }),
        };
      },
    }),
  })),
}));

const {
  bulkUpdatePromptPlatforms,
  bulkUpdatePromptLocations,
  bulkUpdatePromptTags,
  getPromptLocationMatrix,
  getPromptsPageData,
  setPromptActive,
  updatePromptLocations,
} = await import('./prompt');

const capped = (maxPrompts: number): Plan => ({
  ...PLANS.starter,
  limits: { ...PLANS.starter.limits, maxPrompts },
});

describe('setPromptActive', () => {
  beforeEach(() => {
    writes = [];
    usageFails = false;
    plan = capped(50);
  });

  it('refuses to resume a prompt whose locations no longer fit, and writes nothing', async () => {
    // Paused 3-location prompt, and its room was filled while it was paused.
    promptRow = { regions: ['US', 'DE', 'TR'], is_active: false };
    usedLocations = 49;

    const result = await setPromptActive('p1', true);

    expect(result).toMatchObject({ code: 'plan_limit' });
    expect('error' in result && result.error).toContain('49 in place + 3 added');
    expect(writes).toEqual([]);
  });

  it('resumes when the plan has room for every location', async () => {
    promptRow = { regions: ['US', 'DE', 'TR'], is_active: false };
    usedLocations = 47;

    const result = await setPromptActive('p1', true);

    expect(result).toMatchObject({ prompt: { id: 'p1', isActive: true } });
    // Resuming also ends any wait (plan full) (00535's check refuses an active waiting prompt).
    expect(writes).toEqual([{ is_active: true, waiting_since: null }]);
  });

  it('tracks a prompt waiting (plan full) once there is room, ending its wait', async () => {
    promptRow = { regions: ['US'], is_active: false };
    usedLocations = 49;

    const result = await setPromptActive('p1', true);

    expect(result).toMatchObject({ prompt: { isActive: true } });
    expect(writes).toEqual([{ is_active: true, waiting_since: null }]);
  });

  it('still refuses to track a waiting prompt when the plan is full', async () => {
    promptRow = { regions: ['US'], is_active: false };
    usedLocations = 50;

    expect(await setPromptActive('p1', true)).toMatchObject({ code: 'plan_limit' });
    expect(writes).toEqual([]);
  });

  it('always lets a prompt be paused, even over the limit', async () => {
    promptRow = { regions: ['US'], is_active: true };
    usedLocations = 60;

    const result = await setPromptActive('p1', false);

    expect(result).toMatchObject({ prompt: { isActive: false } });
    expect(writes).toEqual([{ is_active: false }]);
  });

  it('lets a prompt that is already active be "resumed" at the limit', async () => {
    promptRow = { regions: ['US'], is_active: true };
    usedLocations = 50;

    const result = await setPromptActive('p1', true);

    expect(result).toMatchObject({ prompt: { isActive: true } });
  });

  it('never limits unlimited plans', async () => {
    plan = capped(-1);
    promptRow = { regions: ['US', 'DE'], is_active: false };
    usedLocations = 5000;

    const result = await setPromptActive('p1', true);

    expect(result).toMatchObject({ prompt: { isActive: true } });
  });

  it('returns an error and writes nothing for a prompt it cannot see', async () => {
    promptRow = null;

    const result = await setPromptActive('p1', true);

    expect(result).toEqual({ error: 'Prompt not found', code: 'not_found' });
    expect(writes).toEqual([]);
  });

  it('returns a failed limit check as a value instead of throwing', async () => {
    promptRow = { regions: ['US'], is_active: false };
    usageFails = true;

    const result = await setPromptActive('p1', true);

    expect(result).toEqual({
      error: "Couldn't check your plan's prompt locations. Try again.",
      code: 'limit_check_failed',
    });
    expect(writes).toEqual([]);
  });
});

describe('updatePromptLocations on paused prompts', () => {
  beforeEach(() => {
    writes = [];
    usageFails = false;
    plan = capped(50);
    usedLocations = 50;
  });

  it('lets a paused prompt gain locations at the limit; they count when it is resumed', async () => {
    promptRow = { regions: ['US'], is_active: false };

    const result = await updatePromptLocations('p1', ['US', 'DE', 'TR']);

    expect(result).toMatchObject({ prompt: { regions: ['US', 'DE', 'TR'] } });
    expect(writes).toEqual([{ regions: ['US', 'DE', 'TR'] }]);
  });

  it('still meters an active prompt gaining locations', async () => {
    promptRow = { regions: ['US'], is_active: true };

    const result = await updatePromptLocations('p1', ['US', 'DE']);

    expect(result).toMatchObject({ code: 'plan_limit' });
    expect(writes).toEqual([]);
  });
});

describe('bulkUpdatePromptLocations (PROMPT-015)', () => {
  beforeEach(() => {
    appliedLocations = [];
    usageFails = false;
    plan = capped(50);
    usedLocations = 10;
    // A city no list names any more: never run, and still on the prompts.
    bulkRows = [
      { id: 'p1', regions: ['US', 'TR~ATLANTIS'], is_active: true },
      { id: 'p2', regions: ['TR~ATLANTIS'], is_active: true },
    ];
  });

  it("stops a location no list names any more, but never a prompt's last one", async () => {
    const result = await bulkUpdatePromptLocations(['p1', 'p2'], 'remove', ['tr~atlantis']);

    expect(result).toEqual({ updated: 1, unchanged: 0, blocked: 1, delta: -1 });
    expect(appliedLocations).toEqual([[{ id: 'p1', regions: ['US'] }]]);
  });

  it('still refuses to add one, and writes nothing', async () => {
    const result = await bulkUpdatePromptLocations(['p1'], 'add', ['TR~ATLANTIS', 'DE']);

    expect(result).toEqual({
      error: 'Unknown location code: TR~ATLANTIS',
      code: 'unknown_location',
      values: { codes: 'TR~ATLANTIS', count: 1 },
    });
    expect(appliedLocations).toEqual([]);
  });
});

describe('bulkUpdatePromptTags (#2378)', () => {
  beforeEach(() => {
    writes = [];
    blockedTagWrites = new Set();
    bulkRows = [
      { id: 'p1', regions: ['US'], is_active: true, tags: ['campaign-x'] },
      { id: 'p2', regions: ['US'], is_active: true, tags: ['campaign-x', 'bottom-funnel'] },
      {
        id: 'p3',
        regions: ['US'],
        is_active: true,
        tags: Array.from({ length: 10 }, (_, i) => `t${i + 1}`),
      },
    ];
  });

  it('adds the missing tags only, and skips a prompt at the cap', async () => {
    const result = await bulkUpdatePromptTags(['p1', 'p2', 'p3'], 'add', ['priority']);

    expect(result).toEqual({ updated: 2, unchanged: 0, blocked: 1 });
    expect(writes).toEqual([
      { tags: ['campaign-x', 'priority'] },
      { tags: ['campaign-x', 'bottom-funnel', 'priority'] },
    ]);
  });

  it('takes tags off, counting prompts without them as unchanged', async () => {
    const result = await bulkUpdatePromptTags(['p1', 'p2'], 'remove', ['campaign-x']);

    expect(result).toEqual({ updated: 2, unchanged: 0, blocked: 0 });
    expect(writes).toEqual([{ tags: [] }, { tags: ['bottom-funnel'] }]);
  });

  it('writes nothing when every prompt already has the tags', async () => {
    const result = await bulkUpdatePromptTags(['p1', 'p2'], 'add', ['campaign-x']);

    expect(result).toEqual({ updated: 0, unchanged: 2, blocked: 0 });
    expect(writes).toEqual([]);
  });

  it('refuses an empty tag list before reading anything', async () => {
    const result = await bulkUpdatePromptTags(['p1'], 'add', ['  ', '']);

    expect(result).toEqual({ error: 'Enter at least one tag.', code: 'no_tag' });
    expect(writes).toEqual([]);
  });

  it('counts only the rows the write actually changed when RLS blocks one', async () => {
    blockedTagWrites = new Set(['p2']);

    const result = await bulkUpdatePromptTags(['p1', 'p2'], 'add', ['priority']);

    // Both updates are attempted; the count is what the database applied.
    expect(writes).toHaveLength(2);
    expect(result).toEqual({ updated: 1, unchanged: 0, blocked: 0 });
  });

  it('reports zero updated when RLS turns every write away, not a silent success', async () => {
    blockedTagWrites = new Set(['p1', 'p2']);

    const result = await bulkUpdatePromptTags(['p1', 'p2'], 'remove', ['campaign-x']);

    expect(writes).toHaveLength(2);
    expect(result).toEqual({ updated: 0, unchanged: 0, blocked: 0 });
  });
});

describe('bulkUpdatePromptPlatforms (00564)', () => {
  // Growth with 300 Claude slots bought: ChatGPT 250, Claude 300, Grok none.
  const growthWithClaude = (): Plan => ({
    ...PLANS.growth,
    slots: {
      'chatgpt-web': 250,
      'gemini-web': 250,
      'google-aio': 250,
      'google-aimode': 250,
      'copilot-web': 250,
      'claude-web': 300,
    },
  });

  beforeEach(() => {
    writes = [];
    blockedTagWrites = new Set();
    capacity.settleSlots.mockClear();
    plan = growthWithClaude();
    slotUsageRows = [{ platform: 'claude-web', slots: 296 }];
    bulkRows = [
      { id: 'p1', regions: ['US', 'GB'], is_active: true, platforms: ['chatgpt-web'] },
      {
        id: 'p2',
        regions: ['US'],
        is_active: true,
        platforms: ['chatgpt-web'],
        waiting_platforms: ['claude-web'],
      },
    ];
  });

  it('adds a platform with free slots, runs a waiting one again, and settles', async () => {
    const result = await bulkUpdatePromptPlatforms(['p1', 'p2'], 'add', ['claude-web']);

    expect(result).toEqual({ updated: 2, unchanged: 0, blocked: 0 });
    expect(writes).toEqual([
      { platforms: ['chatgpt-web', 'claude-web'], waiting_platforms: [] },
      { platforms: ['chatgpt-web', 'claude-web'], waiting_platforms: [] },
    ]);
    expect(capacity.settleSlots).toHaveBeenCalled();
  });

  it('refuses the whole change when a platform has too few free slots', async () => {
    slotUsageRows = [{ platform: 'claude-web', slots: 298 }];
    const result = await bulkUpdatePromptPlatforms(['p1', 'p2'], 'add', ['claude-web']);

    expect(result).toMatchObject({ code: 'slots' });
    expect('error' in result && result.error).toContain('Claude needs 3 slots and has 2 free.');
    expect(writes).toEqual([]);
  });

  it('refuses a platform the plan has no slots for', async () => {
    const result = await bulkUpdatePromptPlatforms(['p1'], 'add', ['grok-web']);

    expect(result).toMatchObject({ code: 'plan_limit' });
    expect(writes).toEqual([]);
  });

  it('removes a platform, never leaving a prompt with nothing to run', async () => {
    bulkRows = [
      { id: 'p1', regions: ['US'], is_active: true, platforms: ['chatgpt-web', 'claude-web'] },
      { id: 'p2', regions: ['US'], is_active: true, platforms: ['claude-web'] },
    ];
    const result = await bulkUpdatePromptPlatforms(['p1', 'p2'], 'remove', ['claude-web']);

    expect(result).toEqual({ updated: 1, unchanged: 0, blocked: 1 });
    expect(writes).toEqual([{ platforms: ['chatgpt-web'], waiting_platforms: [] }]);
    expect(capacity.settleSlots).not.toHaveBeenCalled();
  });

  it('takes no unknown platform and no ChatGPT Shopping', async () => {
    const result = await bulkUpdatePromptPlatforms(['p1'], 'add', [
      'chatgpt-shopping',
      'not-a-platform',
    ]);
    expect(result).toEqual({ error: 'Select at least one platform.', code: 'no_platform' });
  });
});

describe('getPromptsPageData', () => {
  beforeEach(() => {
    plan = capped(50);
    brandIsDemo = false;
    promptRow = null;
    brandReadError = null;
    promptSetRows = [
      {
        id: 'ps1',
        brand_id: 'b1',
        name: 'Prompts',
        created_at: '2026-10-01T00:00:00.000Z',
        updated_at: '2026-10-01T00:00:00.000Z',
        prompts: [
          {
            id: 'p1',
            prompt_set_id: 'ps1',
            text: 'best crm for startups',
            platforms: ['chatgpt-web'],
            regions: ['US'],
            models: [],
            is_active: true,
            prompt_target_urls: [],
            created_at: '2026-10-01T00:00:00.000Z',
          },
        ],
      },
    ];
    positionData = [
      {
        prompt_id: 'p1',
        platform: 'chatgpt-web',
        runs: 4,
        mention_answers: 4,
        position_sum: 8,
        position_count: 4,
        entity_sum: 20,
        entity_count: 4,
      },
    ];
    positionsError = null;
    previousPositionData = null;
    positionsNull = false;
    jsonRpcMissing = false;
    positionCalls = [];
    storedSummaries = null;
    liveSummaryRows = [];
    summaryCalls = [];
    vi.mocked(getPromptVolumes).mockResolvedValue({ volumes: [], quota: {} as VolumeQuota });
    vi.mocked(getPromptVisibilitySummaries).mockResolvedValue({});
    extras.readBrandImprovingActions.mockReset().mockResolvedValue(new Map());
    extras.readUnansweredPromptIds.mockReset().mockResolvedValue([]);
    extras.getPromptTableViews.mockReset().mockResolvedValue({ mine: null, brand: null });
    // The location quota fails here (no brand row), which the page also absorbs.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  const AC12 = { actionId: 'a12', actionNo: 1497, brandNo: 12, avgBefore: null, avgAfter: null };
  const VIEW = { order: ['topic'], hidden: [] };

  it('brings the prompts named only sometimes with the rows, null when unread (00803)', async () => {
    unsteadyAnswer = {
      data: [
        { prompt_id: 'p1', platform: 'gemini', answers: 30, named: 12, answers_7: 7, named_7: 2 },
      ],
      error: null,
    };
    expect((await getPromptsPageData('b1')).unsteady).toEqual({
      p1: [{ platform: 'gemini', answers: 30, named: 12, answers7: 7, named7: 2 }],
    });
    for (const code of ['PGRST202', '57014']) {
      unsteadyAnswer = { data: null, error: { code, message: 'no' } };
      expect((await getPromptsPageData('b1')).unsteady).toBeNull();
    }
  });

  it('brings the Improve links with the rows, and the rest only when asked', async () => {
    extras.readBrandImprovingActions.mockResolvedValue(new Map([['p1', AC12]]));
    const page = await getPromptsPageData('b1');

    expect(page.improving).toEqual({ p1: AC12 });
    expect(extras.readBrandImprovingActions).toHaveBeenCalledWith(expect.anything(), 'b1');
    expect(page).not.toHaveProperty('withoutAnswers');
    expect(page).not.toHaveProperty('tableViews');
    expect(extras.readUnansweredPromptIds).not.toHaveBeenCalled();
    expect(extras.getPromptTableViews).not.toHaveBeenCalled();
    // The volumes, as before, unless left out.
    expect(getPromptVolumes).toHaveBeenCalledOnce();
  });

  it("reads the columns and Track now's prompts in the same round, on request", async () => {
    extras.readUnansweredPromptIds.mockResolvedValue(['p1']);
    extras.getPromptTableViews.mockResolvedValue({ mine: VIEW, brand: null });
    const page = await getPromptsPageData('b1', { first: true, withoutAnswers: true });

    expect(page.withoutAnswers).toEqual(['p1']);
    expect(page.tableViews).toEqual({ mine: VIEW, brand: null });
    expect(extras.getPromptTableViews).toHaveBeenCalledWith('b1');
  });

  it('reads the stage a prompt was written for, and no other value (00610)', async () => {
    const [p1] = promptSetRows[0].prompts as Record<string, unknown>[];
    (promptSetRows[0].prompts as Record<string, unknown>[]).push(
      { ...p1, id: 'p2', funnel_stage: 'choose' },
      { ...p1, id: 'p3', funnel_stage: 'bogus' },
    );
    const page = await getPromptsPageData('b1');
    const prompts = page.promptSets[0].prompts;
    // p1: a database before 00610 has no column at all.
    expect(prompts.map((p) => p.funnelStage)).toEqual([undefined, 'choose', undefined]);
  });

  it('leaves the volumes out with volumes: false, without calling the volumes API', async () => {
    const page = await getPromptsPageData('b1', { volumes: false });

    expect(getPromptVolumes).not.toHaveBeenCalled();
    expect(page.volumes).toEqual([]);
    expect(page.quota).toBeNull();
    expect(page.volumesDegraded).toBe(false);
    expect(page.promptSets[0].prompts.map((p) => p.id)).toEqual(['p1']);
  });

  it('keeps the rows when an extra fails, each said unread on its own', async () => {
    extras.readBrandImprovingActions.mockRejectedValue(new Error('timeout'));
    extras.readUnansweredPromptIds.mockRejectedValue(new Error('timeout'));
    extras.getPromptTableViews.mockRejectedValue(new Error('timeout'));
    const page = await getPromptsPageData('b1', { first: true, withoutAnswers: true });

    expect(page.promptSets[0].prompts.map((p) => p.id)).toEqual(['p1']);
    expect(page.improving).toEqual({});
    expect(page.withoutAnswers).toBeNull();
    expect(page.tableViews).toBeNull();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('fills the Positions column from the position summaries', async () => {
    const page = await getPromptsPageData('b1');

    expect(page.positions.p1.avg).toBe(2);
    expect(page.positions.p1.dots.map((d) => d.id)).toEqual(['chatgpt-web']);
    // The engines the plan includes, from the organization the brand's row embeds.
    expect(planFromOrgRow).toHaveBeenCalledWith(ORG_ROW);
  });

  it('says when the brand’s plan could not be read, the column then reading —', async () => {
    brandReadError = 'could not embed organizations';
    const page = await getPromptsPageData('b1');

    expect(page.positions.p1.avg).toBeNull();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('brand plan read failed'),
      'could not embed organizations',
    );
  });

  it("gives the demo brand Growth's engines in the Positions column, on any plan", async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const [p1] = promptSetRows[0].prompts as Record<string, unknown>[];
    p1.platforms = ['chatgpt-web', 'google-aio'];

    // Starter's engines alone on the organization's own brand…
    const own = await getPromptsPageData('b1');
    expect(own.positions.p1.dots.map((d) => d.id)).toEqual(['chatgpt-web']);

    // …and Growth's on its demo brand.
    brandIsDemo = true;
    const demo = await getPromptsPageData('b1');
    expect(demo.positions.p1.dots.map((d) => d.id)).toEqual(['chatgpt-web', 'google-aio']);
  });

  /** 1000 rows of other prompts, which come before p1's in the RPC's order. */
  const others = () =>
    Array.from({ length: 1000 }, (_, i) => ({
      prompt_id: `other-${String(i).padStart(4, '0')}`,
      platform: 'chatgpt-web',
      runs: 1,
      mention_answers: 0,
      position_sum: 0,
      position_count: 0,
      entity_sum: 0,
      entity_count: 0,
    }));

  it("reads every prompt's positions in one call, past PostgREST's 1000-row cap", async () => {
    // A busy brand's 30 days: p1's row comes after 1000 others. Read as rows,
    // the cap dropped it and p1 read —.
    positionData = [...others(), positionData[0]];

    const page = await getPromptsPageData('b1');

    expect(page.positions.p1.avg).toBe(2);
    // One call per window, the current one and the one before it for the
    // trend, neither paged: paging re-ran the whole aggregate for every page.
    expect(positionCalls).toEqual([
      { fn: 'prompt_position_summaries_json', ranged: false },
      { fn: 'prompt_position_summaries_json', ranged: false },
    ]);
  });

  it("reads the trend's previous window past the cap too", async () => {
    // Before: #3 on average (12 / 4); now #2, so the cell shows ↑1.
    previousPositionData = [...others(), { ...positionData[0], position_sum: 12 }];

    const page = await getPromptsPageData('b1');

    expect(page.positions.p1).toMatchObject({ avg: 2, delta: 1 });
  });

  it('falls back to the row RPC when the web deploys before 00153', async () => {
    jsonRpcMissing = true;

    const page = await getPromptsPageData('b1');

    expect(page.positions.p1.avg).toBe(2);
    expect(positionCalls.map((c) => c.fn)).toEqual([
      'prompt_position_summaries_json',
      'prompt_position_summaries_json',
      'prompt_position_summaries',
      'prompt_position_summaries',
    ]);
  });

  it("shows — when the caller is outside the brand's organization (null sums)", async () => {
    positionsNull = true;

    const page = await getPromptsPageData('b1');

    expect(page.positions.p1).toMatchObject({ avg: null, delta: null });
  });

  it('shows — in the Positions column when the position query fails, instead of failing the page', async () => {
    positionsError = 'canceling statement due to statement timeout';

    const page = await getPromptsPageData('b1');

    expect(page.promptSets[0].prompts.map((p) => p.id)).toEqual(['p1']);
    expect(page.positions.p1).toEqual({ avg: null, delta: null, dots: [], performance: null });
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('position summaries'),
      expect.any(Error),
    );
  });

  /** One prompt and engine's stored sums (00630): 4 answers, named #2 each time. */
  const summaryRow = (promptId: string, extra: Record<string, unknown> = {}) => ({
    prompt_id: promptId,
    platform: 'chatgpt-web',
    runs: 4,
    visible_runs: 4,
    mention_answers: 4,
    citation_answers: 0,
    sum_visibility: 200,
    sum_visibility_visible: 200,
    total_mentions: 6,
    total_citations: 0,
    sum_inv_position: 2,
    inv_position_count: 4,
    last_run_at: '2026-12-14T03:00:00+00:00',
    position_sum: 8,
    position_count: 4,
    entity_sum: 20,
    entity_count: 4,
    prev_runs: 4,
    prev_position_sum: 12,
    prev_position_count: 4,
    ...extra,
  });
  const stored = (rows: Record<string, unknown>[]) => ({
    computed_at: '2026-12-14T04:00:00+00:00',
    window_from: '2026-11-14T04:00:00+00:00',
    window_to: '2026-12-14T04:00:00+00:00',
    rows,
  });

  it("reads a large brand's stored 30 days instead of its answers (00630)", async () => {
    storedSummaries = stored([summaryRow('p1')]);

    const page = await getPromptsPageData('b1');

    expect(page.visibility.p1).toMatchObject({
      runs: 4,
      mentionAnswers: 4,
      totalMentions: 6,
      avgVisibility: 50,
      positionFactor: 0.5,
    });
    expect(page.visibilityDegraded).toBe(false);
    // #2 now, #3 in the 30 days before: up 1, as the live reads give it.
    expect(page.positions.p1).toMatchObject({ avg: 2, delta: 1 });
    expect(getPromptVisibilitySummaries).not.toHaveBeenCalled();
    expect(positionCalls).toEqual([]);
    expect(summaryCalls.map((c) => c.fn)).toEqual(['prompt_summaries_30d_read']);
  });

  it('reads the answers of the prompts added since, and only theirs', async () => {
    const [p1] = promptSetRows[0].prompts as Record<string, unknown>[];
    (promptSetRows[0].prompts as Record<string, unknown>[]).push({
      ...p1,
      id: 'p2',
      created_at: '2026-12-14T09:00:00.000Z',
    });
    storedSummaries = stored([summaryRow('p1')]);
    liveSummaryRows = [summaryRow('p2', { position_sum: 4, prev_runs: 0 })];

    const page = await getPromptsPageData('b1');

    expect(summaryCalls[1]).toMatchObject({
      fn: 'prompt_summaries_live',
      args: { p_brand_id: 'b1', p_prompt_ids: ['p2'] },
    });
    expect(page.positions.p1.avg).toBe(2);
    expect(page.positions.p2).toMatchObject({ avg: 1, delta: null });
    expect(page.visibility.p2.runs).toBe(4);
  });

  it('reads the answers for any other window or a location, and without fresh rows', async () => {
    storedSummaries = stored([summaryRow('p1')]);
    await getPromptsPageData('b1', { days: 7 });
    await getPromptsPageData('b1', { region: 'US' });
    await getPromptsPageData('b1', { from: '2026-11-01T00:00:00Z' });
    expect(summaryCalls).toEqual([]);
    // Each window and the one before it, for the Visibility change.
    expect(getPromptVisibilitySummaries).toHaveBeenCalledTimes(6);

    storedSummaries = null;
    const page = await getPromptsPageData('b1');
    expect(summaryCalls.map((c) => c.fn)).toEqual(['prompt_summaries_30d_read']);
    expect(getPromptVisibilitySummaries).toHaveBeenCalledTimes(8);
    expect(page.positions.p1.avg).toBe(2);
  });

  it("puts each prompt's score over the 30 days before on its figures, from the stored rows (00654)", async () => {
    const [p1] = promptSetRows[0].prompts as Record<string, unknown>[];
    (promptSetRows[0].prompts as Record<string, unknown>[]).push({ ...p1, id: 'p2' });
    const prev = {
      prev_mention_answers: 2,
      prev_citation_answers: 0,
      prev_sum_inv_position: 1,
      prev_inv_position_count: 2,
    };
    storedSummaries = stored([
      summaryRow('p1', { ...prev, prev_visibility_stored: true }),
      // Stored before 00654: its previous parts aren't known yet.
      summaryRow('p2', { ...prev, prev_visibility_stored: false }),
    ]);

    const page = await getPromptsPageData('b1');

    expect(page.visibility.p1.previousScore).toEqual(expect.any(Number));
    expect(page.visibility.p1.previousScore).toBeLessThan(page.visibility.p1.score!);
    expect(page.visibility.p2).not.toHaveProperty('previousScore');
    expect(getPromptVisibilitySummaries).not.toHaveBeenCalled();
  });

  it('reads the period before as long beside the window, for the Visibility change', async () => {
    vi.mocked(getPromptVisibilitySummaries).mockImplementation(async (_brand, opts) =>
      opts?.from === '2026-11-01T00:00:00.000Z'
        ? ({ p1: { score: 40, runs: 4 } } as unknown as Record<string, PromptVisibilitySummary>)
        : ({ p1: { score: 25, runs: 4 } } as unknown as Record<string, PromptVisibilitySummary>),
    );

    const page = await getPromptsPageData('b1', {
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-11T00:00:00.000Z',
      region: 'US',
    });

    expect(vi.mocked(getPromptVisibilitySummaries).mock.calls[1][1]).toEqual({
      from: '2026-10-22T00:00:00.000Z',
      to: '2026-11-01T00:00:00.000Z',
      region: 'US',
    });
    expect(page.visibility.p1).toMatchObject({ score: 40, previousScore: 25 });
  });

  it('keeps the visibility, with no change, when the period before fails to read', async () => {
    vi.mocked(getPromptVisibilitySummaries).mockImplementation(async (_brand, opts) => {
      if (opts?.to === '2026-11-01T00:00:00.000Z') throw new Error('statement timeout');
      return { p1: { score: 40, runs: 4 } } as unknown as Record<string, PromptVisibilitySummary>;
    });

    const page = await getPromptsPageData('b1', {
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-11T00:00:00.000Z',
    });

    expect(page.visibility.p1.score).toBe(40);
    expect(page.visibility.p1).not.toHaveProperty('previousScore');
    expect(page.visibilityDegraded).toBe(false);
  });

  it('shows the prompts without their visibility when that read times out, and says so', async () => {
    vi.mocked(getPromptVisibilitySummaries).mockRejectedValue(
      new Error('canceling statement due to statement timeout'),
    );

    const page = await getPromptsPageData('b1');

    expect(page.promptSets[0].prompts.map((p) => p.id)).toEqual(['p1']);
    expect(page.visibility).toEqual({});
    expect(page.visibilityDegraded).toBe(true);
    expect(page.volumesDegraded).toBe(false);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('visibility summaries'),
      expect.any(Error),
    );
  });
});

describe('getPromptLocationMatrix (PROMPT-015b)', () => {
  const BRAND = '11111111-1111-1111-1111-111111111111';
  beforeEach(() => {
    plan = capped(50);
    positionData = [
      {
        prompt_id: 'p1',
        platform: 'chatgpt-web',
        runs: 4,
        mention_answers: 4,
        position_sum: 10,
        position_count: 4,
        entity_sum: 20,
        entity_count: 4,
      },
    ];
    positionsError = null;
    previousPositionData = null;
    positionsNull = false;
    jsonRpcMissing = false;
    vi.mocked(getPromptVisibilitySummaries).mockImplementation(
      async (_brand, opts): Promise<Record<string, PromptVisibilitySummary>> =>
        opts?.region === 'TR'
          ? {
              p1: {
                score: 35,
                totalMentions: 9,
                totalCitations: 2,
                runs: 6,
              } as PromptVisibilitySummary,
            }
          : {},
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reads each location as the table reads one, and keys the prompt's figures by it", async () => {
    const matrix = await getPromptLocationMatrix(BRAND, {
      from: '2026-10-21T00:00:00Z',
      regions: ['TR', 'US', 'TR', 'not a code'],
    });
    expect(vi.mocked(getPromptVisibilitySummaries).mock.calls.map(([, o]) => o?.region)).toEqual([
      'TR',
      'US',
    ]);
    expect(matrix).toEqual({
      p1: { TR: { score: 35, mentions: 9, citations: 2, position: 2.5, runs: 6 } },
    });
    await expect(getPromptLocationMatrix('nope', { regions: ['TR'] })).rejects.toThrow('invalid');
  });

  it('runs at most three of its heavy reads at once, however many locations', async () => {
    slowReads = { running: 0, most: 0 };
    positionCalls = [];
    vi.mocked(getPromptVisibilitySummaries).mockClear();
    const summaries = vi.mocked(getPromptVisibilitySummaries).getMockImplementation()!;
    vi.mocked(getPromptVisibilitySummaries).mockImplementation((brand, opts) =>
      slowRead(() => summaries(brand, opts)),
    );
    const regions = ['TR', 'US', 'DE', 'FR', 'GB', 'ES', 'IT', 'NL', 'JP', 'BR', 'CA', 'AU'];
    try {
      const matrix = await getPromptLocationMatrix(BRAND, {
        from: '2026-10-21T00:00:00Z',
        regions,
      });
      expect(vi.mocked(getPromptVisibilitySummaries)).toHaveBeenCalledTimes(12);
      expect(positionCalls.filter((c) => c.fn === 'prompt_position_summaries_json')).toHaveLength(
        12,
      );
      expect(slowReads.most).toBe(3);
      expect(matrix.p1.TR).toEqual({
        score: 35,
        mentions: 9,
        citations: 2,
        position: 2.5,
        runs: 6,
      });
    } finally {
      slowReads = null;
    }
  });
});

describe('normalizeTags', () => {
  it('trims, drops empties and duplicates, and caps each tag at 50 characters', () => {
    expect(normalizeTags([' q4 ', '', 'q4', 'x'.repeat(60)])).toEqual(['q4', 'x'.repeat(50)]);
  });

  it('caps the list at 10 tags', () => {
    const many = Array.from({ length: 15 }, (_, i) => `tag-${i}`);
    expect(normalizeTags(many)).toHaveLength(10);
  });

  it('returns an empty list when there are no tags', () => {
    expect(normalizeTags([])).toEqual([]);
  });
});
