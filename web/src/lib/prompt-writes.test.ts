// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * Adding prompts to a topic with the client given (Chat's and MCP's
 * add_prompts): the topic must be the brand's, a text it tracks is skipped,
 * the plan's locations decide tracked or waiting, and only the tracked ones
 * go to `startRuns`; without it nothing starts (MCP: the next scheduled run).
 */

const plan = vi.hoisted(() => ({ maxPrompts: 3 }));
vi.mock('@/lib/guards/plan-guard', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/guards/plan-guard')>();
  const { PLANS } = await import('@/config/plans');
  return {
    ...real,
    getOrgPlan: vi.fn(async () => ({
      ...PLANS.starter,
      limits: { ...PLANS.starter.limits, maxPrompts: plan.maxPrompts },
    })),
  };
});
vi.mock('@/lib/prompt-capacity', () => ({ settleSlots: vi.fn(async () => {}) }));
const askNewPromptVolumes = vi.hoisted(() =>
  vi.fn<(brandId: string) => Promise<void>>(async () => {}),
);
vi.mock('@/lib/new-prompt-volumes', () => ({ askNewPromptVolumes }));

const { createFakeSupabase } = await import('@/lib/chat/testing/fake-supabase');
const { addTopicPromptsWith, ensurePromptSet } = await import('./prompt-writes');
type Client = Parameters<typeof addTopicPromptsWith>[0];

const BRAND = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const TOPIC = '33333333-3333-4333-8333-333333333331';
const OTHER_TOPIC = '33333333-3333-4333-8333-333333333332';

type Row = Record<string, unknown>;
let db: FakeSupabase;
const prompts = () => db.tables.prompts as Row[];
const client = () => db as unknown as Client;

beforeEach(() => {
  plan.maxPrompts = 3;
  db = createFakeSupabase();
  Object.assign(db.tables, {
    brands: [
      {
        id: BRAND,
        organization_id: 'org',
        region: 'US',
        state: null,
        shopping_mode_enabled: false,
      },
      { id: OTHER, organization_id: 'org-2', region: 'US', state: null },
    ],
    topics: [
      { id: TOPIC, brand_id: BRAND, name: 'Pricing', is_active: true },
      { id: OTHER_TOPIC, brand_id: OTHER, name: 'Pricing', is_active: true },
    ],
    prompt_sets: [{ id: 'set-1', brand_id: BRAND, created_at: '2026-01-01T00:00:00Z' }],
    prompts: [
      {
        id: 'p1',
        prompt_set_id: 'set-1',
        // The embed importPromptRowsWith filters on (prompt_sets!inner).
        prompt_sets: { brand_id: BRAND },
        text: 'Best CRM for teams',
        is_active: true,
        platforms: ['chatgpt-web'],
        models: [],
        regions: ['US'],
        created_at: '2026-01-02T00:00:00Z',
      },
    ] as Row[],
  });
  // import_prompts as 00535 runs it: once one doesn't fit, the rest wait.
  db.rpcs = {
    import_prompts: (args) => {
      const max = args.p_max_locations as number;
      let used = prompts().filter((p) => p.is_active).length;
      return (args.p_rows as Row[]).map((row) => {
        const waiting = max !== -1 && used + 1 > max;
        if (!waiting) used += 1;
        const id = `new-${prompts().length + 1}`;
        prompts().push({
          id,
          prompt_set_id: args.p_prompt_set_id,
          text: row.text,
          is_active: !waiting,
        });
        return { idx: row.idx, id, waiting };
      });
    },
  };
});

describe('ensurePromptSet', () => {
  it("finds the brand's own, and makes one for a brand set up without prompts", async () => {
    expect(await ensurePromptSet(client(), BRAND)).toEqual({ id: 'set-1' });
    expect(db.tables.prompt_sets).toHaveLength(1);

    const made = await ensurePromptSet(client(), OTHER);
    expect(made).toHaveProperty('id');
    expect(db.tables.prompt_sets).toHaveLength(2);
    expect(db.tables.prompt_sets[1]).toMatchObject({ brand_id: OTHER, name: 'Prompts' });
  });
});

describe('addTopicPromptsWith', () => {
  it('tracks new texts, skips one the brand tracks, and starts only the tracked', async () => {
    const startRuns = vi.fn(async () => true);
    const result = await addTopicPromptsWith(
      client(),
      BRAND,
      TOPIC,
      ['best crm for  TEAMS', 'crm with a free plan'],
      startRuns,
    );

    expect(result).toMatchObject({
      ok: true,
      code: 'partial',
      added: [{ text: 'crm with a free plan' }],
      skipped: [{ reason: 'duplicate' }],
      analysisStarted: true,
    });
    expect(startRuns).toHaveBeenCalledWith([expect.stringMatching(/^new-/)]);
  });

  it('saves the ones past the plan waiting, and starts nothing without startRuns', async () => {
    plan.maxPrompts = 2;
    const result = await addTopicPromptsWith(client(), BRAND, TOPIC, ['one', 'two']);

    expect(result).toMatchObject({
      ok: true,
      added: [{ text: 'one' }],
      waiting: [{ text: 'two' }],
      analysisStarted: false,
    });
  });

  it("refuses a topic that isn't the brand's", async () => {
    expect(await addTopicPromptsWith(client(), BRAND, OTHER_TOPIC, ['x'])).toMatchObject({
      ok: false,
      reason: 'not_found',
    });
    expect(prompts()).toHaveLength(1);
  });

  it('says so when every text is tracked already', async () => {
    expect(await addTopicPromptsWith(client(), BRAND, TOPIC, ['best crm for teams'])).toMatchObject(
      { ok: false, reason: 'duplicate' },
    );
  });
});

/**
 * A row written for a funnel stage ("By topic") goes to import_prompts with
 * it, which keeps it on the prompt (00610); none for a row without one or
 * with one the app doesn't know.
 */
describe('where added prompts came from (prompts.added_from, 00751)', () => {
  const sentSources = async (origin?: Parameters<typeof addTopicPromptsWith>[6]) => {
    plan.maxPrompts = 10;
    const sent: Row[] = [];
    const run = db.rpcs.import_prompts;
    db.rpcs.import_prompts = (args) => {
      sent.push(...(args.p_rows as Row[]));
      return run(args);
    };
    const texts = ['crm with a free plan', 'crm for a two-person team'];
    await addTopicPromptsWith(client(), BRAND, TOPIC, texts, undefined, undefined, origin);
    return sent.map((r) => r.added_from);
  };

  it('sends Chat and MCP by name, and a topic’s prompts with the topic', async () => {
    expect(await sentSources({ source: 'mcp' })).toEqual([{ source: 'mcp' }, { source: 'mcp' }]);
  });

  it('leaves a stored suggestion’s prompt to the suggestion', async () => {
    expect(await sentSources({ source: 'topic', suggested: ['CRM with a  free plan'] })).toEqual([
      undefined,
      { source: 'topic', detail: 'Pricing' },
    ]);
  });

  it('sends none when the caller names none', async () => {
    expect(await sentSources()).toEqual([undefined, undefined]);
  });
});

describe('importPromptRowsWith', () => {
  it('sends each row’s funnel stage', async () => {
    const { importPromptRowsWith } = await import('./prompt-writes');
    plan.maxPrompts = 10;
    const sent: Row[] = [];
    const run = db.rpcs.import_prompts;
    db.rpcs.import_prompts = (args) => {
      sent.push(...(args.p_rows as Row[]));
      return run(args);
    };
    const row = (idx: number, text: string, funnelStage?: string) => ({
      idx,
      text,
      topic: 'Pricing',
      platforms: ['chatgpt-web'],
      models: [],
      regions: ['US'],
      ...(funnelStage ? { funnelStage: funnelStage as 'choose' } : {}),
    });
    const result = await importPromptRowsWith(client(), BRAND, [
      row(0, 'Best CRM under $50 a month', 'choose'),
      row(1, 'What is a CRM and who needs one?'),
      row(2, 'CRM or a spreadsheet for a small team?', 'bogus'),
    ]);
    expect('imported' in result && result.imported).toHaveLength(3);
    expect(sent.map((r) => r.funnel_stage)).toEqual(['choose', '', '']);
  });

  it('asks for the saved prompts’ keyword analysis (funnel stage, Demand) at once', async () => {
    const { importPromptRowsWith } = await import('./prompt-writes');
    plan.maxPrompts = 10;
    askNewPromptVolumes.mockClear();
    await importPromptRowsWith(client(), BRAND, [
      {
        idx: 0,
        text: 'Best CRM for a team of five',
        topic: 'Pricing',
        platforms: ['chatgpt-web'],
        models: [],
        regions: ['US'],
      },
    ]);
    expect(askNewPromptVolumes).toHaveBeenCalledWith(BRAND, { firstPicks: true });
  });

  it('sends each row’s tags, and counts the rows skipped as tracked already', async () => {
    const { importPromptRowsWith } = await import('./prompt-writes');
    plan.maxPrompts = -1;
    const sent: Row[] = [];
    const run = db.rpcs.import_prompts;
    db.rpcs.import_prompts = (args) => {
      sent.push(...(args.p_rows as Row[]));
      return run(args);
    };
    const row = (idx: number, text: string, tags?: string[]) => ({
      idx,
      text,
      topic: 'Pricing',
      platforms: ['chatgpt-web'],
      models: [],
      regions: ['US'],
      ...(tags ? { tags } : {}),
    });
    const result = await importPromptRowsWith(client(), BRAND, [
      row(0, 'CRM for a bakery', [' local ', 'local', 'smb']),
      row(1, 'best crm for TEAMS'),
      row(2, 'CRM for a florist'),
      row(3, 'crm for a  florist'),
    ]);
    expect(result).toMatchObject({ duplicates: 2 });
    expect(sent.map((r) => [r.text, r.tags])).toEqual([
      ['CRM for a bakery', ['local', 'smb']],
      ['CRM for a florist', []],
    ]);
  });

  it('skips a text tracked past the first 1,000 of the brand’s prompts', async () => {
    const { importPromptRowsWith } = await import('./prompt-writes');
    plan.maxPrompts = -1;
    // PostgREST's max_rows (supabase/config.toml): one read returns 1,000 rows.
    db.maxRows = 1000;
    for (let i = 0; i < 1_200; i++) {
      prompts().push({
        id: `old-${String(i).padStart(4, '0')}`,
        prompt_set_id: 'set-1',
        prompt_sets: { brand_id: BRAND },
        text: `Tracked prompt ${i}`,
        is_active: true,
      });
    }
    const result = await importPromptRowsWith(client(), BRAND, [
      {
        idx: 0,
        text: 'Tracked prompt 1199',
        topic: 'Pricing',
        platforms: ['chatgpt-web'],
        models: [],
        regions: ['US'],
      },
    ]);
    expect(result).toEqual({ imported: [], duplicates: 1 });
  });
});
