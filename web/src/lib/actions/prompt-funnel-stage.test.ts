import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/**
 * A prompt keeps the funnel stage it was written for (prompts.funnel_stage,
 * 00610): a staged suggestion's through addPromptToSet, setup's through
 * savePromptSet. An unknown stage is never written, and a database without
 * the column (before 00610) still saves the prompt, without its stage.
 */

vi.mock('@/lib/posthog-server', () => ({ captureForSessionUser: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn() }));
vi.mock('@/lib/topics-required', () => ({
  NO_TOPICS: 'no_topics',
  NO_TOPICS_MESSAGE: 'no topics',
  brandHasTopics: async () => true,
}));
vi.mock('@/lib/guards/plan-guard', () => ({
  getOrgPlan: async () => PLANS.growth,
  ORG_PLAN_COLUMNS: 'plan',
  planFromOrgRow: () => PLANS.growth,
}));
vi.mock('@/lib/actions/volumes', () => ({ getPromptVolumes: vi.fn() }));
vi.mock('@/lib/prompt-capacity', () => ({ settleSlots: vi.fn(async () => {}) }));
vi.mock('@/lib/actions/tracking', () => ({ getPromptVisibilitySummaries: vi.fn() }));
const askNewPromptVolumes = vi.hoisted(() =>
  vi.fn<(brandId: string) => Promise<void>>(async () => {}),
);
vi.mock('@/lib/new-prompt-volumes', () => ({ askNewPromptVolumes }));

const answers: Record<string, unknown> = {
  prompt_sets: { brand_id: 'b1', id: 's1', name: 'Onboarding Prompts' },
  brands: { organization_id: 'o1', region: 'US', state: null, shopping_mode_enabled: false },
  prompts: { id: 'p1', text: 'a prompt', prompt_set_id: 's1', platforms: ['chatgpt-web'] },
  topics: { id: 't1' },
};
/** Each insert into prompts, as sent. */
let promptInserts: unknown[] = [];
/** The database is before 00610: an insert naming funnel_stage is refused. */
let beforeColumn = false;

const named = (payload: unknown) =>
  JSON.stringify(payload).includes('"funnel_stage"')
    ? {
        code: 'PGRST204',
        message: "Could not find the 'funnel_stage' column of 'prompts' in the schema cache",
      }
    : null;

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      let payload: unknown;
      const result = (one: boolean) => {
        const refused = table === 'prompts' && payload !== undefined && beforeColumn;
        const error = refused ? named(payload) : null;
        if (error) return { data: null, error };
        if (table === 'prompts' && payload !== undefined) {
          const rows = Array.isArray(payload) ? payload : [payload];
          return {
            data: one ? answers.prompts : rows.map((r, i) => ({ id: `p${i + 1}`, ...r })),
            error: null,
          };
        }
        return {
          data: one ? answers[table] : table === 'prompts' ? [] : [answers[table]],
          error: null,
        };
      };
      const chain: unknown = new Proxy(
        {},
        {
          get: (_t, prop) => {
            if (prop === 'then') return (resolve: (v: unknown) => void) => resolve(result(false));
            if (prop === 'single' || prop === 'maybeSingle') return async () => result(true);
            if (prop === 'insert')
              return (arg: unknown) => {
                if (table === 'prompts') {
                  payload = arg;
                  promptInserts.push(arg);
                }
                return chain;
              };
            return () => chain;
          },
        },
      );
      return chain;
    },
    rpc: async () => ({ data: [], error: null }),
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
  }),
}));

const { addPromptToSet, savePromptSet } = await import('./prompt');

beforeEach(() => {
  promptInserts = [];
  beforeColumn = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const stageOf = (insert: unknown) =>
  (Array.isArray(insert) ? insert : [insert]).map(
    (row) => (row as { funnel_stage?: string }).funnel_stage,
  );

describe('addPromptToSet', () => {
  const add = (funnelStage?: string) =>
    addPromptToSet({
      promptSetId: 's1',
      text: 'best crm for small teams',
      platforms: ['chatgpt-web'],
      ...(funnelStage ? { funnelStage: funnelStage as 'choose' } : {}),
    });

  it('keeps a staged suggestion’s stage, and writes none without one or for an unknown one', async () => {
    expect('error' in (await add('choose'))).toBe(false);
    await add();
    await add('bogus');
    expect(promptInserts.map(stageOf)).toEqual([['choose'], [undefined], [undefined]]);
  });

  it('adds the prompt without its stage on a database before 00610', async () => {
    beforeColumn = true;
    expect('error' in (await add('learn'))).toBe(false);
    expect(promptInserts.map(stageOf)).toEqual([['learn'], [undefined]]);
  });
});

describe('savePromptSet', () => {
  const save = () =>
    savePromptSet({
      brandId: 'b1',
      name: 'Onboarding Prompts',
      prompts: [
        {
          text: 'what is a crm',
          category: 'CRM',
          platforms: ['chatgpt-web'],
          funnelStage: 'learn',
        },
        {
          text: 'crm vs spreadsheet',
          category: 'CRM',
          platforms: ['chatgpt-web'],
          funnelStage: 'compare',
        },
        { text: 'my own crm question', category: 'CRM', platforms: ['chatgpt-web'] },
      ],
    });

  it('saves each setup prompt with the stage it was written for', async () => {
    expect('error' in (await save())).toBe(false);
    expect(promptInserts.map(stageOf)).toEqual([['learn', 'compare', undefined]]);
  });

  it('saves them without their stages on a database before 00610', async () => {
    beforeColumn = true;
    expect('error' in (await save())).toBe(false);
    expect(promptInserts.map(stageOf)).toEqual([
      ['learn', 'compare', undefined],
      [undefined, undefined, undefined],
    ]);
  });
});

/**
 * A prompt saved here has no keyword analysis yet: the API is asked for one
 * at once, so its funnel stage and Demand show within minutes, not after
 * the nightly sweep (lib/new-prompt-volumes.ts).
 */
describe('the saved prompts’ keyword analysis', () => {
  it('is asked for at once, for the brand, when a prompt or a setup is saved', async () => {
    askNewPromptVolumes.mockClear();
    await addPromptToSet({
      promptSetId: 's1',
      text: 'best crm for small teams',
      platforms: ['chatgpt-web'],
    });
    await savePromptSet({
      brandId: 'b1',
      name: 'Onboarding Prompts',
      prompts: [{ text: 'my own crm question', category: 'CRM', platforms: ['chatgpt-web'] }],
    });
    expect(askNewPromptVolumes.mock.calls).toEqual([['b1', { firstPicks: true }], ['b1']]);
  });
});

it('asks a new prompt from the location given, else from the brand’s own', async () => {
  const saved = async (region?: string) => {
    await addPromptToSet({ promptSetId: 's1', text: 'crm', platforms: ['chatgpt-web'], region });
    return ([promptInserts.at(-1)].flat()[0] as { regions: string[] }).regions;
  };
  const own = await saved();
  expect(await saved('DE')).toEqual(['DE']);
  expect(await saved('nowhere')).toEqual(own);
});
