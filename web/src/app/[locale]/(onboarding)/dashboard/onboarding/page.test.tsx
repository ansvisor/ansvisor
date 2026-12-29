import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkedSite, keepCheckedSite } from '@/lib/public-tools/checked-site';
import messages from '../../../../../../messages/en.json';

/**
 * Onboarding's suggestions once the day's setup suggestions are used up
 * (429 onboarding_daily_limit): each step says so, and says how to go on,
 * with no Try again; any other failure keeps Try again. The wizard resumes on
 * a brand already created, so the steps are reached without walking them.
 * The topics step asks for its suggestions once, whether it is resumed on or
 * reached from step 2, and not when topics are saved already.
 */

/** The brand's rows the resume reads; prompt sets decide step 3 or step 5. */
const db = vi.hoisted(() => ({
  promptSets: [] as { id: string }[],
  // Onboarded already, with no active plan: the resume opens the plan step.
  onboarded: false,
  // The filters each brands read was made with.
  brandFilters: [] as [string, unknown][][],
  // The organization has its demo brand already.
  hasDemo: false,
  // The own brand is saved: the resume opens on it, past steps 1 and 2.
  ownBrand: true,
  // The organization's plan, as its row has it: none for a new account.
  org: null as {
    subscription_status: string | null;
    plan: string;
    name?: string;
    stripe_subscription_id?: string | null;
    trial_without_card?: boolean;
    no_card_trial_plan?: string | null;
  } | null,
  // The person's organization: none yet for a new account.
  orgId: 'org-1' as string | null,
  // The own brand's competitors (saved by Finish) and runs (tracking_runs).
  competitors: [] as unknown[],
  runs: [] as unknown[],
  // The person's role.
  role: 'admin',
  // The organization's own brands, whatever this person sees (org_brand_count);
  // null: the count fails (a statement timeout).
  orgBrandCount: 1 as number | null,
  // What was written, in order: profile updates and brands created.
  log: [] as unknown[],
  // The person's profile can't be written (a network error).
  profileWriteFails: false,
  // The own brand's tracking code: none unless a test gives it one.
  trackingCode: null as string | null,
  // The account's from_tool (lib/signup-from.ts).
  fromTool: null as string | null,
}));
vi.mock('@/lib/supabase/client', () => {
  /** A query that answers `data` however it ends (single, limit, or awaited). */
  const query = (read: () => unknown, filters?: [string, unknown][]) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'limit', 'order', 'update']) q[m] = () => q;
    q.eq = (column: string, value: unknown) => {
      filters?.push([column, value]);
      return q;
    };
    q.single = async () => ({ data: read() });
    q.maybeSingle = q.single;
    q.then = (resolve: (v: unknown) => unknown) => resolve({ data: read() });
    return q;
  };
  /** The demo brand, for a read that asks for it. */
  const demoRows = (filters: [string, unknown][]) =>
    filters.some(([column, value]) => column === 'is_demo' && value === true)
      ? db.hasDemo
        ? [{ id: 'demo' }]
        : []
      : null;
  const rows: Record<string, () => unknown> = {
    profiles: () => ({
      organization_id: db.orgId,
      onboarding_completed: db.onboarded,
      role: db.role,
    }),
    organizations: () => db.org,
    competitors: () => db.competitors,
    tracking_runs: () => db.runs,
    brands: () =>
      db.ownBrand
        ? [
            {
              id: 'b1',
              organization_id: 'org-1',
              name: 'Acme',
              slug: 'acme',
              tracking_code: db.trackingCode,
              brand_domains: [{ id: 'd1', brand_id: 'b1', domain: 'acme.com', is_primary: true }],
            },
          ]
        : [],
    prompt_sets: () => db.promptSets,
  };
  return {
    createClient: () => ({
      auth: {
        getUser: async () => ({
          data: { user: { id: 'u1', app_metadata: { from_tool: db.fromTool } } },
        }),
      },
      rpc: async (fn: string) =>
        fn === 'org_brand_count' && db.orgBrandCount !== null
          ? { data: db.orgBrandCount, error: null }
          : { data: null, error: { code: '57014', message: 'statement timeout' } },
      from: (table: string) => {
        const filters: [string, unknown][] = [];
        if (table === 'brands') db.brandFilters.push(filters);
        const q = query(
          () => (table === 'brands' ? demoRows(filters) : null) ?? rows[table]?.() ?? null,
          filters,
        );
        if (table === 'profiles') {
          q.update = (values: { organization_id?: string }) => {
            if (db.profileWriteFails) {
              return { eq: async () => ({ error: { message: 'Failed to fetch' } }) };
            }
            db.log.push({ profiles: values });
            if (values.organization_id) db.orgId = values.organization_id;
            return q;
          };
        }
        if (table === 'organizations') {
          q.insert = async (values: { id: string; name: string; slug: string }) => {
            db.log.push({ organizations: { insert: values } });
            return { error: null };
          };
          q.update = (values: unknown) => {
            db.log.push({ organizations: values });
            return q;
          };
        }
        return q;
      },
    }),
  };
});
const prepareDemoBrand = vi.hoisted(() => vi.fn(async () => ({ ok: false, status: 0 })));
vi.mock('@/lib/demo/demo-client', () => ({
  prepareDemoBrand,
  demoPreparation: () => null,
  setDemoHidden: vi.fn(),
}));
// The demo's one explore action: the setup ahead (usePreloadDemo) stays real.
const exploreDemo = vi.hoisted(() => ({ explore: vi.fn(async () => {}), opening: false }));
vi.mock('@/hooks/use-explore-demo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-explore-demo')>()),
  useExploreDemo: () => ({
    explore: exploreDemo.explore,
    opening: exploreDemo.opening,
    setupDialog: { setup: null, onRetry: exploreDemo.explore, onClose: () => {} },
  }),
}));
// The server actions run here through the same fake client, as the person's session would.
vi.mock('@/lib/actions/organization', async () => {
  const fake = async () => (await import('@/lib/supabase/client')).createClient() as never;
  const userId = async () => {
    const { data } = await (
      (await fake()) as {
        auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> };
      }
    ).auth.getUser();
    return data.user?.id ?? null;
  };
  return {
    ensureMyOrganization: async (name: string) => {
      const id = await userId();
      if (!id) throw new Error('Unauthorized');
      const { ensureOrganization } = await import('@/lib/onboarding/organization');
      return ensureOrganization(await fake(), id, name);
    },
    markMyOnboardingCompleted: async () => {
      const id = await userId();
      if (!id) return false;
      const client = (await fake()) as unknown as {
        from: (t: string) => {
          update: (v: unknown) => { eq: (c: string, v: string) => Promise<{ error: unknown }> };
        };
      };
      const { error } = await client
        .from('profiles')
        .update({ onboarding_completed: true })
        .eq('id', id);
      return !error;
    },
  };
});
vi.mock('@/lib/actions/topic', () => ({
  getTopics: vi.fn(async () => [{ id: 't1', name: 'Coffee' }]),
  createTopics: vi.fn(async () => undefined),
}));
const getCompetitors = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []));
vi.mock('@/lib/actions/competitor', () => ({
  getCompetitors,
  addCompetitor: vi.fn(),
}));
const createBrand = vi.hoisted(() => vi.fn());
const updateBrand = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand', () => ({ createBrand, updateBrand, markBrandAsEcommerce: vi.fn() }));
const syncDomains = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/brand-domain', () => ({ syncDomains }));
const getTrackedPromptCount = vi.hoisted(() => vi.fn(async () => 10));
vi.mock('@/lib/actions/prompt', () => ({
  getPromptCapacity: vi.fn(async () => ({ maxPrompts: 50, used: 0 })),
  getTrackedPromptCount,
  savePromptSet: vi.fn(),
}));
vi.mock('@/lib/actions/tracking', () => ({ triggerTrackingCheck: vi.fn() }));
// The end of setup after purchase, on the server: its own tests.
const finishSetup = vi.hoisted(() =>
  vi.fn(async (): Promise<unknown> => ({ ok: true, jobId: 'job1' })),
);
vi.mock('@/lib/actions/setup-after-purchase', () => ({ finishSetupAfterPurchase: finishSetup }));
// Setup in two steps (two-step-setup.ts) only where a test says so: the four
// steps are the rest's, on the cloud and self-hosted.
const flow = vi.hoisted(() => ({ twoSteps: false }));
vi.mock('@/lib/onboarding/two-step-setup', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/onboarding/two-step-setup')>();
  return {
    ...actual,
    setsUpInTwoSteps: (input: Parameters<typeof actual.setsUpInTwoSteps>[0]) =>
      flow.twoSteps && actual.setsUpInTwoSteps({ ...input, userId: 'u2' }),
  };
});
vi.mock('@/lib/actions/volumes', () => ({ bootstrapBrandVolumes: vi.fn() }));
const setup = vi.hoisted(() => ({
  suggestTopics: vi.fn(),
  generatePromptsFromTopics: vi.fn(),
  suggestCompetitors: vi.fn(),
  detectSiteType: vi.fn(async () => ({ siteType: null, industry: null })),
}));
vi.mock('@/lib/ai-brand-setup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai-brand-setup')>()),
  readSiteLanguage: async () => null,
  ...setup,
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn(), setPersonProperties: vi.fn() }));
// The effects depend on these: the same ones every render.
const stable = vi.hoisted(() => ({
  router: { push: () => {}, replace: () => {}, refresh: () => {} },
  store: { addBrand: () => {}, setActiveBrand: () => {}, updateBrand: () => {} },
}));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => stable.router }));
vi.mock('@/stores/use-brand-store', () => ({ useBrandStore: () => stable.store }));
vi.mock('@/components/onboarding/onboarding-frame', () => ({
  OnboardingFrame: ({
    width,
    badge,
    steps,
    children,
  }: {
    width: string;
    badge?: ReactNode;
    steps?: ReactNode;
    children: ReactNode;
  }) => (
    <div data-slot="onboarding-card" data-width={width}>
      {badge}
      {steps}
      {children}
    </div>
  ),
}));
vi.mock('@/components/onboarding/dashboard-preview', () => ({ DashboardPreview: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { default: OnboardingPage } = await import('./page');
const { resetEnsureOrganization } = await import('@/lib/onboarding/organization');
const { track } = await import('@/lib/analytics');
const { toast } = await import('sonner');
const { SetupDailyLimitError } = await import('@/lib/ai-brand-setup');
// The brand's saved topics: Coffee, unless a test says none.
const getTopics = vi.mocked((await import('@/lib/actions/topic')).getTopics);
const createTopics = vi.mocked((await import('@/lib/actions/topic')).createTopics);

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  db.promptSets = [];
  db.ownBrand = true;
  db.onboarded = false;
  db.brandFilters = [];
  db.hasDemo = false;
  db.org = null;
  db.role = 'admin';
  db.orgBrandCount = 1;
  db.orgId = 'org-1';
  db.competitors = [];
  db.runs = [];
  db.log = [];
  db.profileWriteFails = false;
  db.trackingCode = null;
  db.fromTool = null;
  flow.twoSteps = false;
  window.localStorage.clear();
  exploreDemo.opening = false;
  resetEnsureOrganization();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <OnboardingPage />
      </NextIntlClientProvider>,
    );
  });
  // The resume reads, then the step's own suggestions.
  await act(async () => {});
  await act(async () => {});
}

const text = () => container.textContent ?? '';
const button = (name: string | RegExp) =>
  [...container.querySelectorAll('button')].find((b) => {
    const label = b.textContent?.trim() ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
// The Topics and Prompts steps' main buttons say how many they go on with.
const TOPICS_NEXT = /^Continue with \d+ topics?$/;
const PROMPTS_NEXT = /^Continue with \d+ prompts?$/;

describe('setup suggestions used up for the day', () => {
  it('says so on the competitors step, with no Try again', async () => {
    db.promptSets = [{ id: 's1' }];
    setup.suggestCompetitors.mockRejectedValue(new SetupDailyLimitError('limit'));
    await render();
    expect(setup.suggestCompetitors).toHaveBeenCalledOnce();
    expect(text()).toContain(
      'Setup suggestions are used up for today. Try again tomorrow, or add your own.',
    );
    expect(text()).not.toContain("Couldn't fetch competitor suggestions");
    expect(button('Try again')).toBeUndefined();
  });

  it('keeps Try again for any other failure', async () => {
    db.promptSets = [{ id: 's1' }];
    setup.suggestCompetitors.mockRejectedValue(new Error('Server error: 500'));
    await render();
    expect(text()).toContain("Couldn't fetch competitor suggestions right now");
    expect(button('Try again')).toBeDefined();
  });

  it('says on the prompts step to add your own to each topic to continue', async () => {
    setup.generatePromptsFromTopics.mockRejectedValue(new SetupDailyLimitError('limit'));
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(setup.generatePromptsFromTopics).toHaveBeenCalledOnce();
    expect(text()).toContain(
      'Setup suggestions are used up for today. Add your own prompts to each topic below to continue.',
    );
    expect(text()).not.toContain("Couldn't generate prompt suggestions");
  });

  it('says so on the topics step, with no Try again', async () => {
    getTopics.mockResolvedValueOnce([]);
    setup.suggestTopics.mockRejectedValueOnce(new SetupDailyLimitError('limit'));
    await render();
    expect(setup.suggestTopics).toHaveBeenCalledOnce();
    expect(text()).toContain(
      'Setup suggestions are used up for today. Try again tomorrow, or add your own.',
    );
    expect(button('Try again')).toBeUndefined();
  });
});

describe('the prompts step', () => {
  it('offers the suggested prompts as a checklist, 18 ticked, and saves only the ticked ones', async () => {
    const topics = ['Beans', 'Brewing', 'Grinders', 'Gifts'];
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: topics.map((topic) => ({
        topic,
        prompts: [1, 2, 3, 4, 5].map((n) => `Best ${topic.toLowerCase()} question ${n}`),
      })),
    });
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(text()).toContain('What do your customers ask AI?');
    expect(text()).toContain(
      'Tick the questions potential customers ask AI before they buy. Ansvisor asks them every day and shows where you appear, so you can grow your visibility, traffic and revenue.',
    );
    // No meter or list title above the list (owner, 12 Dec 2026): the bar
    // under the step counts the ticked prompts against the plan's room.
    expect(container.querySelector('[data-slot="prompt-meter"]')).toBeNull();
    expect(container.querySelector('[data-slot="prompt-count"]')).toBeNull();
    expect(text()).not.toContain('Your prompt list');
    expect(text()).not.toContain('free trial');
    const prompts = () => container.querySelector<HTMLElement>('[data-slot="setup-prompt-count"]')!;
    expect(prompts().textContent).toBe('18 of 50 prompts ticked');
    // No empty "Topic" header row.
    expect([...container.querySelectorAll('span')].some((el) => el.textContent === 'Topic')).toBe(
      false,
    );
    expect(button(PROMPTS_NEXT)?.textContent).toBe('Continue with 18 prompts');
    // 18 over four topics of five: 5, 5, 4 and 4.
    expect(text()).toContain('5 of 5 ticked');
    expect(text()).toContain('4 of 5 ticked');
    // The first topic is open: all five ticked.
    const boxes = () => [...container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
    expect(boxes().map((b) => b.getAttribute('aria-checked'))).toEqual(Array(5).fill('true'));
    await act(async () => boxes()[0].click());
    expect(prompts().textContent).toBe('17 of 50 prompts ticked');
    const { savePromptSet } = await import('@/lib/actions/prompt');
    await act(async () => button(PROMPTS_NEXT)!.click());
    const saved = vi.mocked(savePromptSet).mock.calls[0][0].prompts.map((p) => p.text);
    expect(saved).toHaveLength(17);
    expect(saved).not.toContain('Best beans question 1');
    expect(saved).toContain('Best beans question 5');
    expect(saved).toContain('Best gifts question 4');
    expect(saved).not.toContain('Best gifts question 5');
  });
  it('asks for prompts Mixed by funnel stage, and labels each with its stage (owner, 11 Dec 2026)', async () => {
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [
        {
          topic: 'Beans',
          prompts: [
            'What is single origin?',
            'Arabica vs robusta',
            'Beans vs pods',
            'Best beans 2027',
            'Best beans for espresso',
          ],
          stages: ['learn', 'compare', 'compare', 'choose', 'choose'],
        },
      ],
    });
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(setup.generatePromptsFromTopics).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Array),
      { stage: 'balanced' },
    );
    // Above the list, a sentence names the three stages; the three sit together
    // on the line under it, with what they mean behind the (i) (owner, 12 Dec 2026).
    const line = container.querySelector('[data-slot="prompt-stages"]')!;
    const [sentence, badges] = [...line.children];
    expect(sentence.textContent).toBe(
      "Each topic's prompts cover the three steps before people buy:",
    );
    expect(sentence.querySelector('[data-stage]')).toBeNull();
    expect(badges.getAttribute('data-slot')).toBe('prompt-stage-badges');
    expect([...badges.querySelectorAll('[data-stage]')].map((b) => b.textContent)).toEqual([
      'Learn · TOFU',
      'Compare · MOFU',
      'Choose · BOFU',
    ]);
    expect(badges.querySelector('[aria-label="What are TOFU, MOFU and BOFU?"]')).not.toBeNull();
    // Each prompt wears its stage, one of each first.
    const rows = [...container.querySelectorAll('[data-slot="prompt-pick"]')];
    expect(rows.map((row) => row.querySelector('[data-stage]')?.textContent)).toEqual([
      'Learn · TOFU',
      'Compare · MOFU',
      'Choose · BOFU',
      'Compare · MOFU',
      'Choose · BOFU',
    ]);
    expect(rows[2].textContent).toContain('Best beans 2027');
    // Saved, each ticked prompt keeps its stage (prompts.funnel_stage, 00610).
    const { savePromptSet } = await import('@/lib/actions/prompt');
    await act(async () => button(PROMPTS_NEXT)!.click());
    const saved = vi.mocked(savePromptSet).mock.calls.at(-1)![0].prompts;
    expect(saved.map((p) => [p.text, p.funnelStage])).toEqual([
      ['What is single origin?', 'learn'],
      ['Arabica vs robusta', 'compare'],
      ['Best beans 2027', 'choose'],
      ['Beans vs pods', 'compare'],
      ['Best beans for espresso', 'choose'],
    ]);
  });
  it('ticks no more than the plan has room for, so no note shows until more are ticked', async () => {
    const { getPromptCapacity } = await import('@/lib/actions/prompt');
    vi.mocked(getPromptCapacity).mockResolvedValueOnce({ maxPrompts: 50, used: 40 });
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: ['Beans', 'Brewing', 'Grinders', 'Gifts'].map((topic) => ({
        topic,
        prompts: [1, 2, 3, 4, 5].map((n) => `Best ${topic.toLowerCase()} question ${n}`),
      })),
    });
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    // The bar's count, amber once past the plan's room.
    const count = () => container.querySelector('[data-slot="setup-prompt-count"]')!;
    expect(count().textContent).toBe('10 of 10 prompts ticked');
    expect(count().className).not.toContain('amber');
    expect(text()).not.toContain('saved as waiting');
    const unticked = container.querySelector<HTMLButtonElement>(
      '[role="checkbox"][aria-checked="false"]',
    )!;
    await act(async () => unticked.click());
    expect(text()).toContain('Your plan can track 10 more prompts: the other 1 will be saved');
    expect(count().textContent).toBe('11 of 10 prompts ticked');
    expect(count().className).toContain('text-amber-700 dark:text-amber-400');
  });
});

/**
 * Back on Topics, then Continue (owner, 12 Dec 2026): the prompts made
 * already stay as they are, ticks and prompts typed in with them, and only
 * topics with none yet get new ones; the day's generations aren't spent again.
 */
describe('going back to Topics', () => {
  const savedTopics = (...names: string[]) =>
    names.map((name, i) => ({ id: `t${i}`, brandId: 'b1', name, isActive: true, createdAt: '' }));
  /** Types into the field with this placeholder, then presses Enter. */
  async function enter(placeholder: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
  }
  const boxes = () => [...container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
  /** Continue on the prompts step: what it saves, each ticked prompt's topic and text. */
  async function saved() {
    const { savePromptSet } = await import('@/lib/actions/prompt');
    await act(async () => button(PROMPTS_NEXT)!.click());
    return vi
      .mocked(savePromptSet)
      .mock.calls.at(-1)![0]
      .prompts.map((p) => [p.category, p.text]);
  }
  /** On the prompts step, then Back to the topics. */
  async function backToTopics() {
    await act(async () => button('Back')!.click());
    expect(text()).toContain('Find the topics your customers ask AI about');
  }

  beforeEach(() => {
    getTopics.mockResolvedValueOnce(savedTopics('Beans', 'Brewing'));
    setup.generatePromptsFromTopics.mockImplementation(
      async (_brand: unknown, topics: string[]) => ({
        topicPrompts: topics.map((topic) => ({
          topic,
          prompts: [1, 2, 3, 4, 5].map((n) => `${topic} question ${n}`),
        })),
      }),
    );
  });

  it('keeps the prompts as they are on the same topics, with no second generation', async () => {
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(text()).toContain('What do your customers ask AI?');
    // The first topic is open: its first prompt unticked, and one typed in.
    await act(async () => boxes()[0].click());
    await enter('Enter new prompt...', 'My own question about beans');
    await backToTopics();
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(text()).toContain('What do your customers ask AI?');
    expect(setup.generatePromptsFromTopics).toHaveBeenCalledOnce();
    // The topics saved already aren't saved again.
    expect(createTopics).toHaveBeenCalledOnce();
    expect(boxes()[0].getAttribute('aria-checked')).toBe('false');
    const prompts = await saved();
    expect(prompts).toHaveLength(10);
    expect(prompts).not.toContainEqual(['Beans', 'Beans question 1']);
    expect(prompts).toContainEqual(['Beans', 'My own question about beans']);
  });

  it('writes prompts only for a topic added, after the others, ticked as its share', async () => {
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    await act(async () => boxes()[0].click());
    await backToTopics();
    await enter('Add custom topic...', 'Gifts');
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(setup.generatePromptsFromTopics).toHaveBeenCalledTimes(2);
    expect(setup.generatePromptsFromTopics.mock.calls[1][1]).toEqual(['Gifts']);
    expect(createTopics).toHaveBeenLastCalledWith('b1', ['Beans', 'Brewing', 'Gifts']);
    expect(boxes()[0].getAttribute('aria-checked')).toBe('false');
    // The first 18 spread over three topics of five: all five of the new one.
    const prompts = await saved();
    expect(prompts.map(([topic]) => topic)).toEqual([
      ...Array(4).fill('Beans'),
      ...Array(5).fill('Brewing'),
      ...Array(5).fill('Gifts'),
    ]);
    expect(prompts).not.toContainEqual(['Beans', 'Beans question 1']);
  });

  it('takes along a topic typed and never added, and stops at ten', async () => {
    await render();
    const type = async (text: string) => {
      const input = document.querySelector<HTMLInputElement>(
        '[placeholder="Add custom topic..."]',
      )!;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        set.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    for (let i = 1; i <= 7; i++) await enter('Add custom topic...', `Own ${i}`);
    await type('Gifts');
    expect(button('Continue with 10 topics')).toBeTruthy();
    await enter('Add custom topic...', 'Gifts');
    await type('Eleventh');
    expect(document.querySelector<HTMLButtonElement>('[aria-label="Add topic"]')!.disabled).toBe(
      true,
    );
    await act(async () => button(/^Own 1$/)!.click());
    await type('Gifts wrapped');
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(createTopics.mock.lastCall![1]).toContain('Gifts wrapped');
    expect(createTopics.mock.lastCall![1]).toHaveLength(10);
  });

  it("brings another tool's prompts, topics and competitors to the steps (#3841)", async () => {
    await render();
    await act(async () => button('Upload')!.click());
    const box = document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'Prompt\tTopic\tTags\tCountry\tCompetitor\nBest chai?\tTea\thot\tTR\tRival\nBest oolong?\t\t\t\t',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const add = [...document.querySelectorAll('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === 'Add',
    ) as HTMLButtonElement;
    await act(async () => add.click());
    // The file's topics are ticked, the ones before them wait unticked.
    expect(button(TOPICS_NEXT)?.textContent).toBe('Continue with 2 topics');
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(createTopics).toHaveBeenLastCalledWith('b1', ['Tea', 'Imported']);
    expect(setup.generatePromptsFromTopics).not.toHaveBeenCalled();
    expect(text()).toContain('Your file');

    const { savePromptSet } = await import('@/lib/actions/prompt');
    vi.mocked(savePromptSet).mockResolvedValueOnce({ waiting: 0 } as never);
    setup.suggestCompetitors.mockResolvedValue({ competitors: [] });
    await act(async () => button(PROMPTS_NEXT)!.click());
    expect(vi.mocked(savePromptSet).mock.calls.at(-1)![0].prompts).toMatchObject([
      { text: 'Best chai?', category: 'Tea', tags: ['hot'], regions: ['TR'] },
      { text: 'Best oolong?', category: 'Imported' },
    ]);
    await act(async () => {});
    expect(text()).toContain('Rival');
  });

  it('drops the prompts of a topic unticked, writing none', async () => {
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    await backToTopics();
    await act(async () => button('Brewing')!.click());
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(text()).toContain('What do your customers ask AI?');
    expect(setup.generatePromptsFromTopics).toHaveBeenCalledOnce();
    expect(createTopics).toHaveBeenLastCalledWith('b1', ['Beans']);
    expect(text()).not.toContain('Brewing');
    expect((await saved()).map(([topic]) => topic)).toEqual(Array(5).fill('Beans'));
  });

  it("keeps the prompts made when a new topic's can't be written, with an empty group for it", async () => {
    await render();
    await act(async () => button(TOPICS_NEXT)!.click());
    await backToTopics();
    setup.generatePromptsFromTopics.mockRejectedValueOnce(new Error('Server error: 500'));
    await enter('Add custom topic...', 'Gifts');
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(setup.generatePromptsFromTopics.mock.calls[1][1]).toEqual(['Gifts']);
    expect(text()).toContain("Couldn't generate prompt suggestions right now");
    expect(text()).toContain('Gifts0 of 0 ticked');
    expect(await saved()).toHaveLength(10);
  });
});

describe('the import, opened for someone from a compare page (#3842)', () => {
  const TITLE = 'Bring your prompts from Otterly';
  const paste = async (value: string) => {
    const box = container.querySelector<HTMLTextAreaElement>('[data-slot="setup-body"] textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        value,
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  beforeEach(() => {
    db.fromTool = 'otterly';
    getTopics.mockResolvedValueOnce([]);
    setup.suggestTopics.mockResolvedValue({ topics: ['Beans', 'Brewing'] });
    setup.suggestCompetitors.mockResolvedValue({ competitors: [] });
  });

  it('says the brand comes first, on the Brand step', async () => {
    getTopics.mockReset();
    getTopics.mockResolvedValue([{ id: 't1', name: 'Coffee' }] as never);
    db.ownBrand = false;
    await render();
    expect(container.querySelector('[data-slot="from-tool"]')?.textContent).toBe(
      'Your brand first, then your prompts from Otterly.',
    );
  });

  it('opens before the topics with the tool picked, and Skip goes on to them for good', async () => {
    await render();
    expect(text()).toContain(TITLE);
    expect(container.querySelector('[data-slot="import-tool"]')?.textContent).toContain('Otterly');
    // Nothing to add yet: Skip alone, no main button.
    expect(button('Add')).toBeUndefined();
    await act(async () => button('Skip')!.click());
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(button(TOPICS_NEXT)?.textContent).toBe('Continue with 2 topics');
    expect(track).toHaveBeenCalledWith(
      'onboarding_import_skipped',
      expect.objectContaining({ from_tool: 'otterly' }),
    );
    // Opened again (a reload): the topics, not the import.
    act(() => root.unmount());
    root = createRoot(container);
    getTopics.mockResolvedValueOnce([]);
    await render();
    expect(text()).not.toContain(TITLE);
  });

  it("adds from the bar, with the file's topics ticked next", async () => {
    await render();
    await paste('Prompt\tTopic\nBest chai?\tTea\nBest oolong?\tTea');
    const bar = container.querySelector('[data-slot="setup-footer"]')!;
    expect(bar.textContent).toContain('2 prompts from your file');
    const add = [...container.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === 'Add',
    );
    expect(add).toHaveLength(1);
    expect(bar.contains(add[0])).toBe(true);
    await act(async () => add[0].click());
    expect(text()).not.toContain(TITLE);
    expect(button(TOPICS_NEXT)?.textContent).toBe('Continue with 1 topic');
  });

  it('stays closed for a value that names no tool', async () => {
    db.fromTool = 'https://evil.example';
    await render();
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(container.innerHTML).not.toContain('evil');
  });

  it('stays closed once topics are saved', async () => {
    getTopics.mockReset();
    getTopics.mockResolvedValue([{ id: 't1', name: 'Coffee' }] as never);
    await render();
    expect(text()).toContain('Find the topics your customers ask AI about');
  });
});

describe('topic suggestions', () => {
  async function type(id: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  /** The topic rows: the checkable buttons above "Add custom topic". */
  const topicRows = () =>
    ['Espresso', 'Cold brew', 'Coffee'].filter((topic) => button(topic) !== undefined);
  /** Holds the suggestions back, so the step shows while they load, as it does for real. */
  function suggestLater() {
    let answer!: () => void;
    setup.suggestTopics.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ topics: ['Espresso', 'Cold brew'] });
      }),
    );
    return () => act(async () => answer());
  }

  it('are fetched once on coming back to the topics step with no topics saved', async () => {
    getTopics.mockResolvedValueOnce([]);
    const answer = suggestLater();
    await render();
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(text()).toContain('Researching topics for your brand...');
    await answer();
    expect(setup.suggestTopics).toHaveBeenCalledOnce();
    expect(setup.suggestTopics).toHaveBeenCalledWith({
      brandName: 'Acme',
      description: '',
      website: 'acme.com',
      language: 'en',
    });
    expect(topicRows()).toEqual(['Espresso', 'Cold brew']);
    expect(button(TOPICS_NEXT)!.disabled).toBe(false);
  });

  it('says behind (i) by the title that prompts sit under topics and come next, with the plan cap', async () => {
    getTopics.mockResolvedValueOnce([]);
    const answer = suggestLater();
    await render();
    await answer();
    // The tips sit behind (i) beside the title; the bar under the step counts
    // the topics, where the tracking plan stood (owner, 14 Dec 2026).
    expect(container.querySelector('h1 [data-slot="info-tip"]')?.getAttribute('aria-label')).toBe(
      'How it works',
    );
    expect(container.querySelector('[data-slot="tracking-plan"]')).toBeNull();
    expect(container.querySelector('[data-slot="setup-topic-count"]')?.textContent).toMatch(
      /^\d+ of 10 topics selected$/,
    );
    // Under the title: what topics are for, and that prompts come next.
    expect(container.querySelector('h1 + p')?.textContent).toBe(
      "Pick the themes potential customers ask AI about. Next, we'll gather the questions they ask under each one.",
    );
    expect(text()).toContain('Prompts sit under topics');
    expect(text()).toContain('Pick topics for a quick start');
    expect(text()).toContain(
      'Next, Ansvisor suggests five prompts for each topic and ticks some for you. Your plan tracks up to 50 prompts. More suggestions wait on the Prompts page.',
    );
    expect(text()).not.toContain('from the dashboard');
  });

  it('show grey rows shaped like the list while they load, under what Ansvisor is doing', async () => {
    getTopics.mockResolvedValueOnce([]);
    const answer = suggestLater();
    await render();
    const skeleton = container.querySelector('[data-slot="suggestion-skeleton"]');
    expect(skeleton?.getAttribute('aria-busy')).toBe('true');
    expect(skeleton?.querySelectorAll('[aria-hidden="true"].rounded-lg')).toHaveLength(5);
    expect(skeleton?.querySelector('[role="status"]')?.textContent).not.toBe('');
    await answer();
    expect(container.querySelector('[data-slot="suggestion-skeleton"]')).toBeNull();
  });

  it("come all ticked, so a person only unticks the ones they don't want", async () => {
    getTopics.mockResolvedValueOnce([]);
    const five = ['Espresso', 'Cold brew', 'Decaf', 'Oat milk', 'Grinders'];
    setup.suggestTopics.mockResolvedValueOnce({ topics: five });
    await render();
    await act(async () => {});
    const ticked = (topic: string) => button(topic)!.getAttribute('aria-pressed') === 'true';
    expect(five.filter(ticked)).toEqual(five);
    await act(async () => button('Decaf')!.click());
    expect(five.filter(ticked)).toEqual(['Espresso', 'Cold brew', 'Oat milk', 'Grinders']);
  });

  it('are fetched once on the way from the brand step, its market included, to the topics step', async () => {
    db.ownBrand = false;
    createBrand.mockResolvedValueOnce({
      brand: {
        id: 'b1',
        organizationId: 'org-1',
        name: 'Acme',
        slug: 'acme',
        region: 'US',
        language: 'en',
        domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
      },
    });
    const answer = suggestLater();
    await render();
    expect(text()).toContain('Set up your brand');
    // The first empty field says where to start, and the bar why Continue
    // waits; no tracking plan beside the form (owner, 14 Dec 2026).
    const summary = () => container.querySelector('[data-slot="setup-summary"]')?.textContent;
    const current = () =>
      container.querySelector('[data-slot="setup-field"][data-state="current"] label')?.textContent;
    expect(container.querySelector('[data-slot="tracking-plan"]')).toBeNull();
    expect(current()).toBe('Brand nameStart here');
    expect(summary()).toBe('Add your brand name and website to continue');
    await type('brandName', 'Acme');
    expect(current()).toBe('WebsiteStart here');
    await type('website', 'acme.com');
    expect(current()).toBeUndefined();
    expect(summary()).toBe('Ready: next, pick your topics');
    // The market is asked on this step, between the website and the
    // description (owner, 23 Dec 2026): no Market step.
    const fields = [...container.querySelectorAll('[data-slot="setup-field"] label')].map((l) =>
      l.getAttribute('for'),
    );
    expect(fields).toEqual(['brandName', 'website', 'region', 'language', 'description']);
    // Under Language: the prompts' language, not the app's (owner, 12 Dec 2026).
    expect(text()).toContain(
      'The language your customers ask AI in, not the language of your Ansvisor screens.',
    );
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(text()).toContain('Researching topics for your brand...');
    await answer();
    expect(createBrand).toHaveBeenCalledOnce();
    expect(setup.suggestTopics).toHaveBeenCalledOnce();
    expect(topicRows()).toEqual(['Espresso', 'Cold brew']);
  });

  it('update the brand in place on Back → Continue, never a second one', async () => {
    db.ownBrand = false;
    const brand = {
      id: 'b1',
      organizationId: 'org-1',
      name: 'Acme',
      slug: 'acme',
      region: 'US',
      language: 'en',
      domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
    };
    createBrand.mockResolvedValueOnce({ brand });
    updateBrand.mockResolvedValueOnce(brand);
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso', 'Cold brew'] });
    await render();
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(text()).toContain('Find the topics your customers ask AI about');

    await act(async () => button('Back')!.click());
    expect(text()).toContain('Set up your brand');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(createBrand).toHaveBeenCalledOnce();
    expect(updateBrand).toHaveBeenCalledExactlyOnceWith('b1', {
      name: 'Acme',
      description: null,
      region: 'US',
      state: null,
      language: 'en',
    });
    // Same domain: nothing to sync; same language and market: topics kept.
    expect(syncDomains).not.toHaveBeenCalled();
    expect(setup.suggestTopics).toHaveBeenCalledOnce();
  });

  it('are not fetched on coming back with topics saved', async () => {
    await render();
    await act(async () => {});
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(setup.suggestTopics).not.toHaveBeenCalled();
    expect(topicRows()).toEqual(['Coffee']);
  });
});

/**
 * Rivals are looked for from the brand step's Continue on, beside the topics, so the
 * last step has them ready instead of a wait (owner, 14 Dec 2026).
 */
describe('competitor suggestions, found early', () => {
  async function type(id: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  const brand = {
    id: 'b1',
    organizationId: 'org-1',
    name: 'Acme',
    slug: 'acme',
    region: 'US',
    language: 'en',
    domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
  };
  const rivals = {
    competitors: [
      { name: 'Rival One', domain: 'rivalone.com' },
      { name: 'Rival Two', domain: 'rivaltwo.com' },
    ],
    isEcommerce: false,
  };
  const foundEarly = () =>
    container.querySelector('[data-slot="competitors-found-early"]')?.textContent;

  beforeEach(async () => {
    db.ownBrand = false;
    createBrand.mockResolvedValueOnce({ brand });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Espresso', prompts: ['Best espresso beans?'] }],
    });
    const { savePromptSet } = await import('@/lib/actions/prompt');
    vi.mocked(savePromptSet).mockResolvedValue({} as never);
  });

  /** The brand and its market filled in, then on to Topics. */
  async function toTopics() {
    await render();
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(text()).toContain('Find the topics your customers ask AI about');
  }
  /** Topics and Prompts done: the last step. */
  async function toCompetitors() {
    await act(async () => button(TOPICS_NEXT)!.click());
    await act(async () => button(PROMPTS_NEXT)!.click());
    await act(async () => {});
    expect(text()).toContain('Who do you want to beat in AI answers?');
  }

  /**
   * The fields and buttons a screen reader can't name (#3443): a field needs
   * a label, aria-label or aria-labelledby; a button its text or aria-label.
   */
  function unnamed() {
    const fields = [...container.querySelectorAll('input, textarea, select')].filter(
      (el) =>
        (el as HTMLInputElement).type !== 'hidden' &&
        !el.closest('[aria-hidden="true"]') &&
        !el.getAttribute('aria-label') &&
        !el.getAttribute('aria-labelledby') &&
        !(el.id && container.querySelector(`label[for="${el.id}"]`)),
    );
    const buttons = [...container.querySelectorAll('button, [role="combobox"]')].filter(
      (el) =>
        !el.getAttribute('aria-label') &&
        !el.getAttribute('aria-labelledby') &&
        !(el.id && container.querySelector(`label[for="${el.id}"]`)) &&
        !el.textContent?.trim(),
    );
    return [...fields, ...buttons].map((el) => el.outerHTML.slice(0, 120));
  }

  it('names every field and button on each step, for screen readers (#3443)', async () => {
    setup.suggestCompetitors.mockResolvedValue(rivals);
    await render();
    expect(unnamed()).toEqual([]);
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(unnamed()).toEqual([]);
    expect(container.querySelector('input[aria-label="Custom topic"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Add topic"]')).not.toBeNull();
    await toCompetitors();
    expect(unnamed()).toEqual([]);
    expect(container.querySelector('input[aria-label="Competitor name"]')).not.toBeNull();
    expect(container.querySelector('input[aria-label="Competitor website"]')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Remove Rival One"]')).not.toBeNull();
  });

  it('lets the keyboard tick and untick a suggested competitor (#3443)', async () => {
    setup.suggestCompetitors.mockResolvedValue(rivals);
    await toTopics();
    await toCompetitors();
    const toggle = () =>
      [...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) =>
        b.textContent?.includes('Rival One'),
      )!;
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    // Enter or Space on a button is a click: it reaches the row's own toggle once.
    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await act(async () => toggle().click());
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    // Remove stays its own button, outside the toggle.
    expect(toggle().querySelector('button')).toBeNull();
  });

  it("are asked for at the brand step's Continue, and ready on the last step with no second search", async () => {
    setup.suggestCompetitors.mockResolvedValue(rivals);
    await toTopics();
    expect(setup.suggestCompetitors).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        brandName: 'Acme',
        website: 'acme.com',
        language: 'en',
        region: 'US',
      }),
    );
    expect(setup.suggestTopics).toHaveBeenCalledOnce();

    await toCompetitors();
    expect(setup.suggestCompetitors).toHaveBeenCalledOnce();
    expect(foundEarly()).toBe(
      'Found while you set up your topics: 2 rivals in your market (United States).',
    );
    expect(text()).toContain('Rival One');
    expect(text()).toContain('Rival Two');
    expect(container.querySelector('[data-slot="setup-competitor-count"]')?.textContent).toBe(
      '2 competitors selected',
    );
  });

  it('are asked for again only when the brand or market changes, the old ones dropped', async () => {
    setup.suggestCompetitors.mockResolvedValue(rivals);
    updateBrand.mockResolvedValue(brand);
    await toTopics();
    // Back → Continue with nothing changed: no second search.
    await act(async () => button('Back')!.click());
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(setup.suggestCompetitors).toHaveBeenCalledOnce();

    // A new brand name: asked again, and the first search's rivals go.
    setup.suggestCompetitors.mockResolvedValue({
      competitors: [{ name: 'Rival Three', domain: 'rivalthree.com' }],
      isEcommerce: false,
    });
    updateBrand.mockResolvedValue({ ...brand, name: 'Acme Coffee' });
    await act(async () => button('Back')!.click());
    await type('brandName', 'Acme Coffee');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expect(setup.suggestCompetitors).toHaveBeenCalledTimes(2);
    expect(setup.suggestCompetitors).toHaveBeenLastCalledWith(
      expect.objectContaining({ brandName: 'Acme Coffee' }),
    );

    await toCompetitors();
    expect(text()).toContain('Rival Three');
    expect(text()).not.toContain('Rival One');
  });

  it('are asked for again after a failed search, with nothing said about it', async () => {
    setup.suggestCompetitors
      .mockRejectedValueOnce(new Error('Server error: 500'))
      .mockResolvedValue(rivals);
    await toTopics();
    await toCompetitors();
    expect(setup.suggestCompetitors).toHaveBeenCalledTimes(2);
    expect(text()).toContain('Rival One');
    expect(text()).not.toContain("Couldn't fetch competitor suggestions");
  });

  it('still out on the last step: no rows or Start until they come, and no "found" line', async () => {
    let answer!: (value: typeof rivals) => void;
    setup.suggestCompetitors.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await toTopics();
    await toCompetitors();
    expect(text()).not.toContain('Rival One');
    expect(button(/^Start tracking/)).toBeUndefined();

    await act(async () => answer(rivals));
    expect(setup.suggestCompetitors).toHaveBeenCalledOnce();
    expect(text()).toContain('Rival One');
    expect(button('Start tracking with 2 competitors')).toBeDefined();
    expect(foundEarly()).toBeUndefined();
  });

  it('turn on Product Visibility for an online store only once the prompts are saved', async () => {
    const { markBrandAsEcommerce } = await import('@/lib/actions/brand');
    const { savePromptSet } = await import('@/lib/actions/prompt');
    setup.suggestCompetitors.mockResolvedValue({ ...rivals, isEcommerce: true });
    await toTopics();
    await act(async () => button(TOPICS_NEXT)!.click());
    // It updates the prompts one by one: none are saved yet.
    expect(markBrandAsEcommerce).not.toHaveBeenCalled();

    await act(async () => button(PROMPTS_NEXT)!.click());
    await act(async () => {});
    expect(markBrandAsEcommerce).toHaveBeenCalledExactlyOnceWith('b1');
    expect(vi.mocked(savePromptSet).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(markBrandAsEcommerce).mock.invocationCallOrder[0],
    );
  });
});

describe('the plan step', () => {
  // The trial check, the first-month code's check, and Checkout's answer.
  const trialAvailable = { value: true };
  const noCard = { value: false };
  // The no-card trial's start (POST api/stripe/trial): its answer.
  const trialStart = { body: { url: '/dashboard/onboarding' } as object, status: 200 };
  const promo = { status: 200 };
  const answer = async (url: string, init?: RequestInit) =>
    url === '/api/stripe/trial' && init?.method === 'POST'
      ? Response.json(trialStart.body, { status: trialStart.status })
      : url === '/api/stripe/trial'
        ? Response.json({
            trialAvailable: trialAvailable.value,
            trialDays: 7,
            noCard: noCard.value,
          })
        : url === '/api/stripe/promo-code'
          ? Response.json(
              promo.status === 200
                ? {
                    valid: true,
                    code: 'SAVE50',
                    percentOff: 50,
                    amountOff: null,
                    duration: 'once',
                    durationInMonths: null,
                  }
                : { error: 'Internal error' },
              { status: promo.status },
            )
          : Response.json({ url: '#checkout' });
  const fetchMock = vi.fn(answer);
  /** What was sent to Checkout. */
  const checkoutBody = () =>
    JSON.parse(
      (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(
        ([url]) => url === '/api/stripe/checkout',
      )![1].body as string,
    );
  const modeButtons = (mode: 'buy' | 'trial') => [
    ...container.querySelectorAll<HTMLButtonElement>(`[data-mode="${mode}"]`),
  ];
  const slots = (slot: string) =>
    [...container.querySelectorAll(`[data-slot="${slot}"]`)].map((el) => el.textContent);
  const choices = () =>
    [...container.querySelectorAll('[data-choice]')].map((el) => el.textContent);
  async function choose(choice: 'trial' | 'month' | 'year') {
    await act(async () => {
      container.querySelector<HTMLButtonElement>(`[data-choice="${choice}"]`)!.click();
    });
  }

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    trialAvailable.value = true;
    noCard.value = false;
    trialStart.body = { url: '/dashboard/onboarding' };
    trialStart.status = 200;
    promo.status = 200;
    fetchMock.mockClear();
    fetchMock.mockImplementation(answer);
    vi.stubGlobal('fetch', fetchMock);
    db.onboarded = true;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    getCompetitors.mockResolvedValue([]);
  });

  it('comes straight after the competitors, the last of five steps, with no "What do you work on?"', async () => {
    db.onboarded = false;
    db.promptSets = [{ id: 's1' }];
    setup.suggestCompetitors.mockResolvedValue({
      competitors: [{ name: 'Rival', domain: 'rival.com' }],
      isEcommerce: false,
    });
    await render();
    // Tracking starts with the plan step's Checkout, so the button only goes on.
    expect(button('Start tracking with 1 competitor')).toBeUndefined();
    expect(container.querySelector('[data-slot="tracking-starts"]')?.textContent).toBe(
      'Next, choose how to start. Tracking starts when you start the free trial or buy a plan.',
    );
    await act(async () => button('Continue with 1 competitor')!.click());
    await act(async () => {});
    expect(text()).toContain('Choose how to start');
    expect(text()).not.toContain('What do you work on?');
    // The named steps: five (the market is on Brand), the plan's the current one.
    const steps = [...container.querySelectorAll('[data-slot="setup-steps"] > li')];
    expect(steps.map((li) => li.textContent)).toEqual([
      'Brand',
      'Topics',
      'Prompts',
      'Competitors',
      'Plan',
    ]);
    expect(steps.findIndex((li) => li.getAttribute('aria-current') === 'step')).toBe(4);
    // Today's flow: no setup after purchase, and its events as they were.
    expect(finishSetup).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot="manage-plan"]')).toBeNull();
    expect(db.log).toEqual([{ profiles: { onboarding_completed: true } }]);
    expect(
      vi.mocked(track).mock.calls.some(([, props]) => props && 'setup_after_purchase' in props),
    ).toBe(false);
  });

  it('offers the demo brand in one line under the plans, for someone not ready to add a card', async () => {
    db.onboarded = true;
    await render();
    expect(text()).toContain('Choose how to start');
    const line = container.querySelector('[data-slot="explore-demo"]')!;
    expect(line.textContent).toBe('Not ready for a card? Explore a sample brand first →');
    // The old box is gone.
    expect(text()).not.toContain('Explore a demo brand');
    // The own brand, read without the demo brand.
    expect(db.brandFilters).toContainEqual([
      ['organization_id', 'org-1'],
      ['is_demo', false],
    ]);
    await act(async () => button('Explore a sample brand first →')!.click());
    expect(exploreDemo.explore).toHaveBeenCalledTimes(1);
  });

  it('offers the demo only as the line under the plans, not as a choice: the trial stays the main path', async () => {
    await render();
    expect(choices()).not.toContain('Demo · no card');
    expect(container.querySelector('[data-choice="demo"]')).toBeNull();
    expect(container.querySelector('[data-slot="start-choice-divider"]')).toBeNull();
    // The trial is chosen, its plans shown, the demo's line below them.
    expect(
      container.querySelector('[data-choice][aria-pressed="true"]')?.getAttribute('data-choice'),
    ).toBe('trial');
    expect(container.querySelector('[data-plan]')).not.toBeNull();
    const line = container.querySelector('[data-slot="explore-demo"]')!;
    expect(line.textContent).toBe('Not ready for a card? Explore a sample brand first →');
    expect(
      container.querySelector('[data-slot="card-note"]')!.compareDocumentPosition(line) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await act(async () => button('Explore a sample brand first →')!.click());
    expect(exploreDemo.explore).toHaveBeenCalledTimes(1);
    // The demo's one event, as before, saying it came from the line.
    expect(track).toHaveBeenCalledWith('onboarding_step_completed', {
      step: 6,
      step_name: 'plan',
      choice: 'demo',
      entry: 'link',
    });
    // No Checkout for the demo.
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/stripe/checkout');
  });

  it('waits on the line while the demo opens', async () => {
    exploreDemo.opening = true;
    await render();
    const line = container.querySelector<HTMLButtonElement>('[data-slot="explore-demo"] button')!;
    expect(line.disabled).toBe(true);
    expect(line.textContent).toBe('Setting up the demo…');
  });

  it('opens on the free trial, while the workspace may have one', async () => {
    await render();
    const pressed = container.querySelector('[data-choice][aria-pressed="true"]');
    expect(pressed?.getAttribute('data-choice')).toBe('trial');
    expect(modeButtons('trial').map((b) => b.textContent)).toEqual([
      'Start 7-day free trial',
      'Start 7-day free trial',
    ]);
    expect(modeButtons('buy')).toEqual([]);
  });

  it('offers one choice of how to start, then one button on each plan, a card for both', async () => {
    await render();
    await choose('month');
    expect(text()).toContain('Choose how to start');
    expect(text()).not.toContain('Start Your 7-Day Free Trial');
    expect(text()).not.toContain('No charge today');
    // The first-month offer is on the cards, not by Monthly.
    expect(choices()).toEqual(['7-day trial', 'Monthly50% off 1st month', 'YearlySave 20%']);
    expect(text()).not.toContain('50% off the first month');
    // Monthly, with the first-month offer: its price large on the card.
    expect(modeButtons('buy').map((b) => b.textContent)).toEqual(['Buy now', 'Buy now']);
    expect(modeButtons('trial')).toEqual([]);
    expect(slots('plan-price')[0]).toContain('$24.50first month');
    expect(slots('due-amount')).toEqual(['$24.50', '$124.50']);
    expect(slots('start-terms')).toEqual(['Full plan from day one', 'Full plan from day one']);
    expect(slots('limited-offer')).toEqual(['Limited offer', 'Limited offer']);
    expect(slots('trust-line')).toEqual([
      'Secure checkout with Stripe · Cancel any time',
      'Secure checkout with Stripe · Cancel any time',
    ]);
    expect(container.querySelector('[data-slot="card-note"]')?.textContent).toBe(
      'Card required for both.',
    );
    // Billing's own taglines and features, not onboarding's copy of them.
    expect(text()).toContain('For small teams getting started with AI visibility');
    expect(text()).toContain('50 prompts tracked');
    expect(text()).not.toContain('Core Platform Features');
    // The demo's line stays below the plans.
    expect(container.querySelector('[data-slot="explore-demo"]')).not.toBeNull();
  });

  it("says what is ready to track, from the own brand's real setup", async () => {
    getCompetitors.mockResolvedValue([
      { id: 'c1', name: 'Crema Club' },
      { id: 'c2', name: 'Origin Box' },
    ]);
    await render();
    await act(async () => {});
    expect(getTrackedPromptCount).toHaveBeenCalledWith('b1');
    expect(container.querySelector('[data-slot="ready-to-track"]')?.textContent).toBe(
      'Ready to track for Acme: 10 prompts · 1 topic · 2 competitors',
    );
    expect(container.querySelector('[data-slot="ready-to-track"] strong')?.textContent).toBe(
      'Acme',
    );
  });

  it('says nothing of it when the setup could not be read', async () => {
    getTrackedPromptCount.mockRejectedValueOnce(new Error('offline'));
    await render();
    await act(async () => {});
    expect(container.querySelector('[data-slot="ready-to-track"]')).toBeNull();
  });

  it('shows the trial with nothing due today, when it ends and what follows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-28T12:00:00Z'));
    await render();
    await choose('trial');
    expect(modeButtons('trial').map((b) => b.textContent)).toEqual([
      'Start 7-day free trial',
      'Start 7-day free trial',
    ]);
    expect(slots('due-amount')).toEqual(['$0', '$0']);
    expect(slots('start-terms')).toEqual([
      'Free until Nov 4, then $24.50 for your first month (SAVE50), then $49/monthLimited AI usage for 7 daysOr start now: $24.50 today with SAVE50',
      'Free until Nov 4, then $124.50 for your first month (SAVE50), then $249/monthLimited AI usage for 7 daysOr start now: $124.50 today with SAVE50',
    ]);
    // The offer waits for the first paid month: no Limited offer price on the trial.
    expect(text()).not.toContain('Limited offer');
  });

  it('buys now with the first-month offer, and starts the trial with it for its first paid month', async () => {
    await render();
    await choose('month');
    await act(async () => modeButtons('buy')[0].click());
    expect(checkoutBody()).toEqual({
      planId: 'starter',
      organizationId: 'org-1',
      interval: 'month',
      mode: 'buy',
      promotionCode: 'SAVE50',
    });

    act(() => root.unmount());
    root = createRoot(container);
    fetchMock.mockClear();
    await render();
    await act(async () => modeButtons('trial')[1].click());
    expect(checkoutBody()).toEqual({
      planId: 'growth',
      organizationId: 'org-1',
      interval: 'month',
      mode: 'trial',
      promotionCode: 'SAVE50',
    });
  });

  it('buys a year at its price, without the code', async () => {
    await render();
    await choose('year');
    expect(slots('due-amount')).toEqual(['$470', '$2,390']);
    expect(modeButtons('buy').map((b) => b.textContent)).toEqual([
      'Choose Starter',
      'Choose Growth',
    ]);
    await act(async () => modeButtons('buy')[1].click());
    expect(checkoutBody()).toEqual({
      planId: 'growth',
      organizationId: 'org-1',
      interval: 'year',
      mode: 'buy',
    });
  });

  it('says by the button when Checkout would not open, and stops waiting', async () => {
    await render();
    await choose('month');
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/stripe/checkout'
        ? Response.json({ error: 'Price not configured for this plan' }, { status: 400 })
        : answer(url),
    );
    await act(async () => modeButtons('buy')[1].click());
    const growth = container.querySelector('[data-plan="growth"]')!;
    expect(growth.querySelector('[role="alert"]')?.textContent).toBe(
      "Couldn't open the checkout. Try again.",
    );
    expect(modeButtons('buy').map((b) => b.textContent)).toEqual(['Buy now', 'Buy now']);
    expect(modeButtons('buy').every((b) => !b.disabled)).toBe(true);
  });

  it('turns to buying once Checkout finds the trial used', async () => {
    await render();
    await choose('trial');
    fetchMock.mockImplementation(async (url: string) =>
      url === '/api/stripe/checkout'
        ? Response.json({ error: 'Trial used', code: 'trial_unavailable' }, { status: 409 })
        : answer(url),
    );
    await act(async () => modeButtons('trial')[0].click());
    expect(choices()).toEqual(['Monthly50% off 1st month', 'YearlySave 20%']);
    expect(container.querySelector('[data-plan="starter"] [role="alert"]')?.textContent).toBe(
      "This workspace's free trial has been used. Buy now to start the plan.",
    );
    expect(text()).toContain('Choose Your Plan');
  });

  it('keeps the offer as configured when its code could not be checked', async () => {
    promo.status = 500;
    await render();
    await choose('month');
    await act(async () => {});
    expect(slots('due-amount')).toEqual(['$24.50', '$124.50']);
    await act(async () => modeButtons('buy')[0].click());
    expect(checkoutBody()).toMatchObject({ promotionCode: 'SAVE50' });
  });

  it('offers only buying once the trial was used', async () => {
    trialAvailable.value = false;
    await render();
    expect(text()).toContain('Choose Your Plan');
    expect(choices()).toEqual(['Monthly50% off 1st month', 'YearlySave 20%']);
    expect(modeButtons('trial')).toEqual([]);
    expect(slots('start-terms')).toEqual([]);
    expect(container.querySelector('[data-slot="card-note"]')?.textContent).toBe('Card required.');
  });

  it('shows the plain price with the first-month offer off', async () => {
    vi.stubEnv('NEXT_PUBLIC_FIRST_MONTH_OFFER', 'off');
    await render();
    await choose('month');
    expect(choices()).toEqual(['7-day trial', 'Monthly', 'YearlySave 20%']);
    expect(modeButtons('buy').map((b) => b.textContent)).toEqual([
      'Choose Starter',
      'Choose Growth',
    ]);
    expect(slots('due-amount')).toEqual(['$49', '$249']);
    expect(text()).not.toContain('Limited offer');
    expect(text()).not.toContain('50%');
    expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/stripe/promo-code');
    await act(async () => modeButtons('buy')[0].click());
    expect(checkoutBody()).toEqual({
      planId: 'starter',
      organizationId: 'org-1',
      interval: 'month',
      mode: 'buy',
    });
  });

  it('starts the demo brand setup ahead for an organization with none yet', async () => {
    await render();
    await act(async () => {});
    expect(prepareDemoBrand).toHaveBeenCalledTimes(1);
  });

  it('starts nothing ahead when the demo brand is there already', async () => {
    db.hasDemo = true;
    await render();
    await act(async () => {});
    expect(prepareDemoBrand).not.toHaveBeenCalled();
  });

  it('names the choice on its events, where it comes last, with no position', async () => {
    await render();
    await act(async () => modeButtons('trial')[0].click());
    expect(track).toHaveBeenCalledWith('onboarding_step_completed', {
      step: 6,
      step_name: 'plan',
      plan_id: 'starter',
      choice: 'trial',
    });
    expect(track).toHaveBeenCalledWith('onboarding_plan_selected', {
      plan_id: 'starter',
      checkout_mode: 'trial',
      choice: 'trial',
    });
    expect(track).toHaveBeenCalledWith('onboarding_step_viewed', { step: 6, step_name: 'plan' });
    expect(vi.mocked(track).mock.calls.some(([, props]) => props && 'position' in props)).toBe(
      false,
    );
  });

  it('never starts the no-card trial by itself where the plan step comes last', async () => {
    noCard.value = true;
    getCompetitors.mockResolvedValue([{ id: 'c1', name: 'Crema Club' }]);
    await render();
    await act(async () => {});
    expect(text()).toContain('Choose how to start');
    expect(
      (fetchMock.mock.calls as unknown as [string, RequestInit?][]).filter(
        ([url, init]) => url === '/api/stripe/trial' && init?.method === 'POST',
      ),
    ).toEqual([]);
  });

  it('keeps the plan step, with the brand, for a brand set up under the old order', async () => {
    getCompetitors.mockResolvedValue([{ id: 'c1', name: 'Crema Club' }]);
    await render();
    await act(async () => {});
    expect(text()).toContain('Choose how to start');
    expect(text()).not.toContain('How do you want to start?');
    expect(container.querySelector('[data-slot="start-intro"]')).toBeNull();
    expect(container.querySelector('[data-slot="ready-to-track"]')?.textContent).toBe(
      'Ready to track for Acme: 10 prompts · 1 topic · 1 competitor',
    );
    expect(button('Back')).toBeDefined();
    // Its demo opens from the line as before: onboarding is marked completed
    // already, and the brand stays as set up (nothing written or removed).
    await act(async () => button('Explore a sample brand first →')!.click());
    expect(exploreDemo.explore).toHaveBeenCalledTimes(1);
    expect(db.log).toEqual([]);
    expect(track).toHaveBeenCalledWith('onboarding_step_completed', {
      step: 6,
      step_name: 'plan',
      choice: 'demo',
      entry: 'link',
    });
  });

  describe('as the first screen (the choice)', () => {
    const inserted = () =>
      db.log.filter(
        (row) => (row as { organizations?: { insert?: unknown } }).organizations?.insert,
      );

    beforeEach(() => {
      // A new admin: no organization, no brand, onboarding not finished.
      db.onboarded = false;
      db.orgId = null;
      db.ownBrand = false;
      db.orgBrandCount = 0;
    });

    it('opens a new admin on the choice, with no organization made until a choice is', async () => {
      await render();
      expect(text()).toContain('How do you want to start?');
      // A new person may have the free trial: no organization needed to say so.
      expect(container.querySelector('[data-slot="start-intro"]')?.textContent).toBe(
        'With the 7-day free trial, you add a card and nothing is charged until it ends. Cancel any time. Then set up your brand, and its tracking starts.',
      );
      expect(choices()).toEqual(['7-day trial', 'Monthly50% off 1st month', 'YearlySave 20%']);
      expect(modeButtons('trial').map((b) => b.textContent)).toEqual([
        'Start 7-day free trial',
        'Start 7-day free trial',
      ]);
      expect(modeButtons('trial').every((b) => !b.disabled)).toBe(true);
      // Nothing before it, and no brand yet: no Back, no steps, no brand line.
      expect(button('Back')).toBeUndefined();
      expect(container.querySelector('[data-slot="setup-steps"]')).toBeNull();
      expect(container.querySelector('[data-slot="ready-to-track"]')).toBeNull();
      expect(text()).not.toContain('Set up your brand');
      // Opening it makes no organization (someone with an invitation leaves
      // none behind), and nothing reads one: the demo is built ahead once it exists.
      expect(inserted()).toEqual([]);
      expect(db.log).toEqual([]);
      // Only whether the free trial starts without a card is asked (00582).
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/stripe/trial']);
      expect(prepareDemoBrand).not.toHaveBeenCalled();
      // The plan step's event, first.
      expect(
        vi.mocked(track).mock.calls.filter(([event]) => event === 'onboarding_step_viewed'),
      ).toEqual([['onboarding_step_viewed', { step: 6, step_name: 'plan', position: 'first' }]]);

      // A reload makes none either.
      act(() => root.unmount());
      root = createRoot(container);
      await render();
      expect(text()).toContain('How do you want to start?');
      expect(db.log).toEqual([]);
    });

    describe('with a no-card trial today', () => {
      const trialStarts = () =>
        (fetchMock.mock.calls as unknown as [string, RequestInit?][])
          .filter(([url, init]) => url === '/api/stripe/trial' && init?.method === 'POST')
          .map(([, init]) => JSON.parse(init!.body as string));

      beforeEach(() => {
        noCard.value = true;
      });

      it("starts Growth's trial by itself, with no choice shown, then setup after it", async () => {
        vi.stubGlobal('location', { href: '' });
        await render();
        // The organization, named for now, made once; then the trial, once.
        expect(inserted()).toEqual([
          {
            organizations: {
              insert: { id: db.orgId, name: 'My workspace', slug: 'my-workspace' },
            },
          },
        ]);
        expect(trialStarts()).toEqual([{ planId: 'growth', organizationId: db.orgId }]);
        expect(window.location.href).toBe('/dashboard/onboarding');
        expect(text()).not.toContain('How do you want to start?');
        expect(choices()).toEqual([]);
        expect(container.querySelector('[data-slot="trial-starting"]')?.textContent).toBe(
          'Starting your free trial…7 days, no card needed. This takes a few seconds.',
        );
        expect(track).toHaveBeenCalledWith('onboarding_plan_selected', {
          plan_id: 'growth',
          checkout_mode: 'trial',
          choice: 'trial',
          entry: 'auto',
          position: 'first',
        });
      });

      it("shows the choice, a card's, once the day's no-card trials started", async () => {
        trialStart.body = { code: 'daily_cap' };
        trialStart.status = 403;
        await render();
        expect(trialStarts()).toHaveLength(1);
        expect(text()).toContain('How do you want to start?');
        expect(container.querySelector('[data-slot="start-intro"]')?.textContent).toBe(
          'With the 7-day free trial, you add a card and nothing is charged until it ends. Cancel any time. Then set up your brand, and its tracking starts.',
        );
      });

      it('shows the choice, still without a card, when the trial was refused for its e-mail', async () => {
        trialStart.body = { code: 'disposable_email' };
        trialStart.status = 400;
        await render();
        expect(container.querySelector('[data-slot="start-intro"]')?.textContent).toBe(
          'The 7-day free trial needs no card, and nothing is charged. Then set up your brand, and its tracking starts.',
        );
        expect(modeButtons('trial').every((b) => !b.disabled)).toBe(true);
      });

      it('offers only buying when the trial turns out used', async () => {
        trialStart.body = { code: 'trial_unavailable' };
        trialStart.status = 409;
        // Asked again once the organization is made, the trial says used too.
        fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
          if (init?.method === 'POST') trialAvailable.value = false;
          return answer(url, init);
        });
        await render();
        expect(modeButtons('trial')).toEqual([]);
        expect(modeButtons('buy').length).toBeGreaterThan(0);
      });
    });

    it('makes one organization when asked twice at once', async () => {
      const supabase = (await import('@/lib/supabase/client')).createClient();
      const { ensureOrganization } = await import('@/lib/onboarding/organization');
      const [first, second] = await Promise.all([
        ensureOrganization(supabase as never, 'u1', 'My workspace'),
        ensureOrganization(supabase as never, 'u1', 'My workspace'),
      ]);
      expect(second).toEqual(first);
      expect(first.created).toBe(true);
      expect(inserted()).toHaveLength(1);
      expect(await ensureOrganization(supabase as never, 'u1', 'My workspace')).toEqual({
        id: first.id,
        created: false,
      });
    });

    it('starts the trial in Checkout with the organization made on the click, then setup after it', async () => {
      await render();
      await act(async () => modeButtons('trial')[1].click());
      // The organization, named for now, and the person in it: once.
      expect(inserted()).toEqual([
        { organizations: { insert: { id: db.orgId, name: 'My workspace', slug: 'my-workspace' } } },
      ]);
      expect(db.log).toEqual([...inserted(), { profiles: { organization_id: db.orgId } }]);
      expect(checkoutBody()).toEqual({
        planId: 'growth',
        organizationId: db.orgId,
        interval: 'month',
        mode: 'trial',
        promotionCode: 'SAVE50',
      });
      expect(track).toHaveBeenCalledWith('onboarding_step_completed', {
        step: 6,
        step_name: 'plan',
        plan_id: 'growth',
        choice: 'trial',
        position: 'first',
      });
      expect(track).toHaveBeenCalledWith('onboarding_plan_selected', {
        plan_id: 'growth',
        checkout_mode: 'trial',
        choice: 'trial',
        position: 'first',
      });
      // Nothing about onboarding is marked: setup comes after Checkout.
      expect(
        db.log.some(
          (row) => 'onboarding_completed' in ((row as { profiles?: object }).profiles ?? {}),
        ),
      ).toBe(false);
    });

    it.each([
      ['month', 'monthly', 0, { mode: 'buy', interval: 'month', promotionCode: 'SAVE50' }],
      ['year', 'yearly', 1, { mode: 'buy', interval: 'year' }],
    ] as const)('buys %s now, its event naming it %s', async (pick, name, card, sent) => {
      await render();
      await choose(pick);
      await act(async () => modeButtons('buy')[card].click());
      expect(checkoutBody()).toMatchObject({ organizationId: db.orgId, ...sent });
      expect(track).toHaveBeenCalledWith(
        'onboarding_plan_selected',
        expect.objectContaining({ checkout_mode: 'buy', choice: name, position: 'first' }),
      );
    });

    it('opens the sample brand with no setup: onboarding marked completed, then the demo', async () => {
      exploreDemo.explore.mockImplementationOnce(async () => {
        db.log.push('explore');
      });
      await render();
      await act(async () => button('Explore a sample brand first →')!.click());
      // The organization first, then onboarding marked completed, then the demo.
      expect(db.log).toEqual([
        ...inserted(),
        { profiles: { organization_id: db.orgId } },
        { profiles: { onboarding_completed: true } },
        'explore',
      ]);
      expect(inserted()).toHaveLength(1);
      expect(exploreDemo.explore).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith('onboarding_step_completed', {
        step: 6,
        step_name: 'plan',
        choice: 'demo',
        entry: 'link',
        position: 'first',
      });
      expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/stripe/checkout');
      expect(createBrand).not.toHaveBeenCalled();
    });

    it('stays on the choice, saying so, when onboarding could not be marked completed', async () => {
      // Back on the choice with its organization (a canceled Checkout).
      db.orgId = 'org-1';
      db.org = { subscription_status: null, plan: 'starter', stripe_subscription_id: null };
      await render();
      db.profileWriteFails = true;
      await act(async () => button('Explore a sample brand first →')!.click());
      expect(exploreDemo.explore).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith("Couldn't open the demo brand. Try again.");
      expect(text()).toContain('How do you want to start?');
    });

    it('says so when the organization could not be made: no Checkout, and the choice stays', async () => {
      db.profileWriteFails = true;
      await render();
      expect(toast.error).not.toHaveBeenCalled();
      await act(async () => modeButtons('trial')[0].click());
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't set up your workspace. Please try again.",
      );
      expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain('/api/stripe/checkout');
      expect(text()).toContain('How do you want to start?');
      // Asked again, it tries again.
      expect(modeButtons('trial').every((b) => !b.disabled)).toBe(true);
    });

    it('never marks onboarding completed for the sample brand without an organization: no loop', async () => {
      // The organization can't be made: /api/demo would fail, and onboarding
      // marked completed with no organization would bounce between the
      // dashboard and here.
      db.profileWriteFails = true;
      await render();
      await act(async () => button('Explore a sample brand first →')!.click());
      expect(toast.error).toHaveBeenCalledWith(
        "We couldn't set up your workspace. Please try again.",
      );
      expect(exploreDemo.explore).not.toHaveBeenCalled();
      // Nothing written to the profile: onboarding stays open.
      expect(db.log).toEqual(inserted());
      expect(text()).toContain('How do you want to start?');
    });

    it('falls through to the choice for someone onboarded with no organization, never to the dashboard', async () => {
      db.onboarded = true;
      const push = vi.spyOn(stable.router, 'push');
      await render();
      expect(push).not.toHaveBeenCalled();
      expect(text()).toContain('How do you want to start?');
    });

    it('comes back to the choice after a canceled Checkout, with no other organization', async () => {
      db.orgId = 'org-1';
      db.org = { subscription_status: null, plan: 'starter', stripe_subscription_id: null };
      await render();
      expect(text()).toContain('How do you want to start?');
      expect(inserted()).toEqual([]);
      await act(async () => modeButtons('trial')[0].click());
      expect(checkoutBody()).toMatchObject({ organizationId: 'org-1', mode: 'trial' });
    });

    it('comes back to the choice from the sample brand, with no brand of its own yet', async () => {
      db.orgId = 'org-1';
      db.onboarded = true;
      db.hasDemo = true;
      await render();
      expect(text()).toContain('How do you want to start?');
      expect(button('Back')).toBeUndefined();
      expect(inserted()).toEqual([]);
      // The demo is still one line away, under the plans.
      expect(container.querySelector('[data-slot="explore-demo"]')).not.toBeNull();
      expect(container.querySelector('[data-choice="demo"]')).toBeNull();
    });

    it.each(['canceled', 'past_due', 'unpaid', 'incomplete_expired'])(
      'opens the read-only dashboard for a new admin whose trial is %s before setup is finished',
      async (status) => {
        // The trial started from the choice; no brand yet, onboarding open.
        db.orgId = 'org-1';
        db.org = { subscription_status: status, plan: 'starter', stripe_subscription_id: 'sub_1' };
        const push = vi.spyOn(stable.router, 'push');
        await render();
        // Billing is reachable there; the choice and setup's writes are not offered.
        expect(push).toHaveBeenCalledWith('/dashboard');
        expect(text()).not.toContain('How do you want to start?');
        expect(createBrand).not.toHaveBeenCalled();
      },
    );

    it('keeps the old order for a member who is no admin', async () => {
      db.orgId = 'org-1';
      root = createRoot(container);
      db.org = null;
      db.role = 'manager';
      await render();
      expect(text()).not.toContain('How do you want to start?');
      expect(text()).toContain('Set up your brand');
    });

    it('resumes a brand set up under the old order where it stopped, not on the choice', async () => {
      db.orgId = 'org-1';
      db.ownBrand = true;
      db.orgBrandCount = 1;
      db.promptSets = [{ id: 's1' }];
      setup.suggestCompetitors.mockResolvedValue({
        competitors: [{ name: 'Rival', domain: 'rival.com' }],
        isEcommerce: false,
      });
      await render();
      expect(text()).toContain('Who do you want to beat in AI answers?');
      expect(button('Continue with 1 competitor')).toBeDefined();
      expect(text()).not.toContain('How do you want to start?');
    });

    it('never opens on a self-hosted install: setup, its organization made with the brand', async () => {
      vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
      createBrand.mockResolvedValueOnce({
        brand: { id: 'b1', organizationId: 'x', name: 'Acme', slug: 'acme', domains: [] },
      });
      setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
      await render();
      expect(text()).toContain('Set up your brand');
      expect(text()).not.toContain('How do you want to start?');
      expect(db.log).toEqual([]);
      expect(fetchMock).not.toHaveBeenCalled();

      const input = (id: string, value: string) => {
        const el = container.querySelector<HTMLInputElement>(`#${id}`)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      await act(async () => input('brandName', 'Acme'));
      await act(async () => input('website', 'acme.com'));
      await act(async () => button('Continue')!.click());
      expect(inserted()).toEqual([
        { organizations: { insert: { id: db.orgId, name: 'Acme', slug: 'acme' } } },
      ]);
      expect(createBrand).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: db.orgId }),
      );
    });
  });
});

describe('setup after purchase', () => {
  const stepDots = () => [...container.querySelectorAll('[data-slot="setup-steps"] > li')];
  async function type(id: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  /** The events sent with the setup-after-purchase property. */
  const flowEvents = () =>
    vi
      .mocked(track)
      .mock.calls.filter(([, props]) => props?.setup_after_purchase === true)
      .map(([event, props]) => [event, props?.step]);

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ trialAvailable: false, trialDays: 7 })),
    );
    // A trial started, and no brand of the organization's own yet.
    db.onboarded = true;
    db.org = { subscription_status: 'trialing', plan: 'growth' };
    db.ownBrand = false;
    db.orgBrandCount = 0;
    finishSetup.mockResolvedValue({ ok: true, jobId: 'job1' });
    setup.suggestCompetitors.mockResolvedValue({
      competitors: [{ name: 'Rival', domain: 'rival.com' }],
      isEcommerce: false,
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("keeps each step's main button in the footer, right of Back", async () => {
    await render();
    expect(text()).toContain('Set up your brand');
    // The first step: no Back, its button alone on the footer's right. The
    // (i) beside a count in the bar is no step button.
    const buttons = (el: Element) =>
      [...el.querySelectorAll('button:not([data-slot="info-tip"])')].map((b) => b.textContent);
    let footer = container.querySelector('[data-slot="setup-footer"]')!;
    expect(buttons(footer)).toEqual(['Continue']);

    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    footer = container.querySelector('[data-slot="setup-footer"]')!;
    expect(buttons(footer)).toEqual(['Back', 'Start tracking with 1 competitor']);
  });

  it('shows every step in the same wide card, its footer on the bottom', async () => {
    createBrand.mockResolvedValueOnce({
      brand: {
        id: 'b1',
        organizationId: 'org-1',
        name: 'Acme',
        slug: 'acme',
        region: 'US',
        language: 'en',
        domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
      },
    });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Espresso', prompts: ['Best espresso beans?'] }],
    });
    const { savePromptSet } = await import('@/lib/actions/prompt');
    vi.mocked(savePromptSet).mockResolvedValueOnce({} as never);
    // The step fills the card (a column) and its footer sits on the bottom:
    // by its own auto margin, or by the content above it taking the room.
    const expectSameCard = (title: string) => {
      expect(text()).toContain(title);
      const card = container.querySelector<HTMLElement>('[data-slot="onboarding-card"]')!;
      expect(card.dataset.width).toBe('wide');
      const footer = card.querySelector('[data-slot="setup-footer"]')!;
      const step = footer.parentElement!;
      expect(step.parentElement).toBe(card);
      expect(step.className.split(' ')).toEqual(
        expect.arrayContaining(['flex', 'flex-1', 'flex-col']),
      );
      expect(step.lastElementChild).toBe(footer);
      expect(
        footer.classList.contains('mt-auto') ||
          footer.previousElementSibling!.classList.contains('flex-1'),
      ).toBe(true);
    };
    await render();

    expectSameCard('Set up your brand');
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    expectSameCard('Find the topics your customers ask AI about');
    await act(async () => button(TOPICS_NEXT)!.click());
    expectSameCard('What do your customers ask AI?');
    await act(async () => button(PROMPTS_NEXT)!.click());
    await act(async () => {});
    expectSameCard('Who do you want to beat in AI answers?');
  });

  it('opens at the website step, never the plan step, with four steps', async () => {
    const push = vi.spyOn(stable.router, 'push');
    await render();
    expect(push).not.toHaveBeenCalled();
    expect(text()).toContain('Set up your brand');
    expect(text()).not.toContain('Choose how to start');
    expect(stepDots()).toHaveLength(4);
    expect(track).toHaveBeenCalledWith('onboarding_step_viewed', {
      step: 1,
      step_name: 'brand_setup',
      setup_after_purchase: true,
    });
  });

  it('fills in the site checked on the free readiness page, until the brand is made (#3833)', async () => {
    keepCheckedSite('brewline.example');
    await render();
    expect(container.querySelector<HTMLInputElement>('#website')!.value).toBe('brewline.example');
    expect(checkedSite()).toBe('brewline.example');
    act(() => root.unmount());
    root = createRoot(container);
    db.ownBrand = true;
    db.orgBrandCount = 1;
    db.promptSets = [{ id: 's1' }];
    await render();
    expect(checkedSite()).toBeNull();
  });

  it('walks the setup, then starts tracking at once and lands on the dashboard with the run', async () => {
    createBrand.mockImplementationOnce(async () => {
      db.log.push('createBrand');
      return {
        brand: {
          id: 'b1',
          organizationId: 'org-1',
          name: 'Acme',
          slug: 'acme',
          region: 'US',
          language: 'en',
          domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
        },
      };
    });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Espresso', prompts: ['Best espresso beans?'] }],
    });
    const { savePromptSet } = await import('@/lib/actions/prompt');
    vi.mocked(savePromptSet).mockResolvedValueOnce({} as never);
    await render();

    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    // Onboarding stays as it is: left half-way, setup resumes from the brand's own data.
    expect(db.log).toEqual(['createBrand']);
    expect(text()).toContain('Find the topics your customers ask AI about');
    await act(async () => button(TOPICS_NEXT)!.click());
    expect(text()).toContain('What do your customers ask AI?');
    // No free trial meter above the list (owner, 12 Dec 2026): the bar counts
    // the prompt against the trial's room.
    expect(container.querySelector('[data-slot="prompt-meter"]')).toBeNull();
    expect(container.querySelector('[data-slot="setup-prompt-count"]')?.textContent).toMatch(
      /^1 of \d+ prompts? ticked$/,
    );
    // The prompts are made for the plan's engines (Growth's), as the alignment leaves them.
    await act(async () => button(PROMPTS_NEXT)!.click());
    await act(async () => {});
    expect(vi.mocked(savePromptSet).mock.calls[0][0].prompts[0].platforms.length).toBeGreaterThan(
      2,
    );
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(text()).toContain(
      "AI answers often name several brands. We'll track how often each rival shows up next to you or instead of you, so you see where you lead and where to catch up.",
    );
    expect(stepDots()).toHaveLength(4);
    expect(container.querySelector('[data-slot="tracking-starts"]')?.textContent).toBe(
      'Your free trial plan is active. Tracking starts as soon as you finish, and the first answers arrive within minutes.',
    );
    expect(button('Continue with 1 competitor')).toBeUndefined();

    vi.stubGlobal('location', { href: '' });
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(finishSetup).toHaveBeenCalledTimes(1);
    expect(finishSetup).toHaveBeenCalledWith('b1');
    expect(window.location.href).toBe('/dashboard?jobId=job1');
    expect(toast.success).toHaveBeenCalledWith('Setup complete! Your first tracking is starting.');
    expect(text()).not.toContain('Choose how to start');
    // The page writes nothing to the profile: the server marks onboarding completed.
    expect(db.log).toEqual(['createBrand']);
    // The events and step names as they were, with the property; the
    // market is on step 1, so no step 2 event (its numbers kept, 23 Dec 2026).
    expect(flowEvents()).toEqual(
      expect.arrayContaining([
        ['onboarding_step_viewed', 1],
        ['onboarding_step_completed', 1],
        ['onboarding_step_completed', 3],
        ['onboarding_step_completed', 4],
        ['onboarding_step_viewed', 5],
        ['onboarding_step_completed', 5],
        ['onboarding_finished', undefined],
      ]),
    );
    expect(flowEvents()).not.toContainEqual(['onboarding_step_completed', 2]);
    expect(track).toHaveBeenCalledWith('onboarding_finished', {
      paid: true,
      setup_after_purchase: true,
    });
  });

  it('follows Checkout from the choice: setup with the plan, the workspace named after the brand', async () => {
    // Back from Checkout: the plan is on, onboarding still open (the choice
    // marked nothing), and the workspace keeps the name it was made with.
    db.onboarded = false;
    db.org = { subscription_status: 'trialing', plan: 'growth', name: 'My workspace' };
    createBrand.mockImplementationOnce(async () => {
      db.log.push('createBrand');
      return {
        brand: {
          id: 'b1',
          organizationId: 'org-1',
          name: 'Acme',
          slug: 'acme',
          region: 'US',
          language: 'en',
          domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
        },
      };
    });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
    setup.generatePromptsFromTopics.mockResolvedValue({
      topicPrompts: [{ topic: 'Espresso', prompts: ['Best espresso beans?'] }],
    });
    const { savePromptSet } = await import('@/lib/actions/prompt');
    vi.mocked(savePromptSet).mockResolvedValueOnce({} as never);
    await render();
    expect(text()).toContain('Set up your brand');
    expect(text()).not.toContain('How do you want to start?');
    expect(stepDots()).toHaveLength(4);

    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
    // The workspace takes the brand's name, once the brand is there.
    // Onboarding stays open as it was: nothing written to the profile before Finish.
    expect(db.log).toEqual(['createBrand', { organizations: { name: 'Acme' } }]);
    await act(async () => button(TOPICS_NEXT)!.click());
    await act(async () => button(PROMPTS_NEXT)!.click());
    await act(async () => {});
    // The prompts on the plan bought (Growth's engines), not Starter's.
    expect(vi.mocked(savePromptSet).mock.calls[0][0].prompts[0].platforms.length).toBeGreaterThan(
      2,
    );
    vi.stubGlobal('location', { href: '' });
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(finishSetup).toHaveBeenCalledWith('b1');
    expect(window.location.href).toBe('/dashboard?jobId=job1');
  });

  it('keeps a workspace renamed since, or named after a brand, as it is', async () => {
    db.onboarded = false;
    db.org = { subscription_status: 'trialing', plan: 'growth', name: 'Acme Group' };
    createBrand.mockResolvedValueOnce({
      brand: { id: 'b1', organizationId: 'org-1', name: 'Acme', slug: 'acme', domains: [] },
    });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso'] });
    await render();
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    await act(async () => button('Continue')!.click());
    expect(db.log).toEqual([]);
  });

  it('resumes a setup left half-way, and its Finish still skips the plan step', async () => {
    // Onboarded, the brand and its prompts saved, no competitor yet and never
    // tracked: the brand's own data says setup was left, as the dashboard reads it.
    db.ownBrand = true;
    db.orgBrandCount = 1;
    db.promptSets = [{ id: 's1' }];
    const push = vi.spyOn(stable.router, 'push');
    await render();
    expect(push).not.toHaveBeenCalled();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(stepDots()).toHaveLength(4);
    expect(track).toHaveBeenCalledWith('onboarding_step_viewed', {
      step: 5,
      step_name: 'competitors',
      setup_after_purchase: true,
    });
    vi.stubGlobal('location', { href: '' });
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(finishSetup).toHaveBeenCalledWith('b1');
    expect(window.location.href).toBe('/dashboard?jobId=job1');
  });

  it('lands the sample brand’s explorer, back from buying, on the dashboard with the run too', async () => {
    // The sample brand explored, then a plan bought from it, and the own
    // brand's setup stopped at its competitors.
    db.hasDemo = true;
    db.ownBrand = true;
    db.orgBrandCount = 1;
    db.promptSets = [{ id: 's1' }];
    await render();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    vi.stubGlobal('location', { href: '' });
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(finishSetup).toHaveBeenCalledWith('b1');
    expect(window.location.href).toBe('/dashboard?jobId=job1');
  });

  it('resumes it the same for an onboarding not finished (a new account back from Checkout)', async () => {
    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    await render();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(stepDots()).toHaveLength(4);
  });

  it.each([
    ['its competitors are saved (Finish pressed)', () => (db.competitors = [{ id: 'c1' }])],
    ['it was tracked already', () => (db.runs = [{ id: 'r1' }])],
    ['the organization has another brand', () => (db.orgBrandCount = 2)],
  ])('sends someone onboarded with a brand to the dashboard when %s', async (_, given) => {
    db.ownBrand = true;
    db.orgBrandCount = 1;
    db.promptSets = [{ id: 's1' }];
    given();
    const push = vi.spyOn(stable.router, 'push');
    await render();
    expect(push).toHaveBeenCalledWith('/dashboard');
  });

  describe('a plan that lapsed after the subscription', () => {
    const lapse = () => {
      db.org = { subscription_status: 'canceled', plan: 'growth', stripe_subscription_id: 'sub_1' };
    };

    it('opens the read-only dashboard instead of setup, for an onboarding not finished', async () => {
      db.onboarded = false;
      db.ownBrand = true;
      db.promptSets = [{ id: 's1' }];
      lapse();
      const push = vi.spyOn(stable.router, 'push');
      await render();
      expect(push).toHaveBeenCalledWith('/dashboard');
      expect(text()).not.toContain('Who do you want to beat in AI answers?');
    });

    it('writes nothing at Finish: Billing opens for its admin, saying why', async () => {
      db.ownBrand = true;
      db.orgBrandCount = 1;
      db.promptSets = [{ id: 's1' }];
      await render();
      expect(text()).toContain('Who do you want to beat in AI answers?');
      lapse();
      vi.stubGlobal('location', { href: '' });
      await act(async () => button('Start tracking with 1 competitor')!.click());
      const { addCompetitor } = await import('@/lib/actions/competitor');
      expect(addCompetitor).not.toHaveBeenCalled();
      expect(finishSetup).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalledWith(
        "Your plan isn't active any more, so setup is paused. Choose a plan in Billing, then set up your brand.",
      );
      expect(window.location.href).toBe('/dashboard/settings/billing');
    });

    it('makes no brand: the read-only dashboard for a manager', async () => {
      db.role = 'manager';
      await render();
      expect(text()).toContain('Set up your brand');
      await type('brandName', 'Acme');
      await type('website', 'acme.com');
      lapse();
      vi.stubGlobal('location', { href: '' });
      await act(async () => button('Continue')!.click());
      expect(createBrand).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/dashboard');
    });

    it('saves no topics or prompts', async () => {
      db.ownBrand = true;
      db.orgBrandCount = 1;
      await render();
      expect(text()).toContain('Find the topics your customers ask AI about');
      lapse();
      vi.stubGlobal('location', { href: '' });
      await act(async () => button(TOPICS_NEXT)!.click());
      const { createTopics } = await import('@/lib/actions/topic');
      expect(createTopics).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/dashboard/settings/billing');
    });
  });

  it('falls through to the choice for an admin onboarded with no organization, never to the dashboard', async () => {
    // The dashboard sends anyone with no organization here: pushing it back would loop.
    db.orgId = null;
    db.org = null;
    const push = vi.spyOn(stable.router, 'push');
    await render();
    expect(push).not.toHaveBeenCalled();
    expect(text()).toContain('How do you want to start?');
  });

  it('lands on the dashboard without a job when no run could be started', async () => {
    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    finishSetup.mockResolvedValueOnce({ ok: true, jobId: null });
    await render();
    vi.stubGlobal('location', { href: '' });
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(window.location.href).toBe('/dashboard');
  });

  it('goes to the plan step, as before, when the plan is no longer active at the end', async () => {
    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    finishSetup.mockResolvedValueOnce({ ok: false, reason: 'no_plan' });
    await render();
    await act(async () => button('Start tracking with 1 competitor')!.click());
    await act(async () => {});
    expect(text()).toContain('Choose Your Plan');
    expect(stepDots()).toHaveLength(5);
    expect(db.log).toEqual([{ profiles: { onboarding_completed: true } }]);
  });

  it('stays on the competitors, to try again, when setup could not be finished', async () => {
    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    finishSetup.mockResolvedValueOnce({ ok: false, reason: 'failed' });
    await render();
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(toast.error).toHaveBeenCalledWith("We couldn't finish setup. Please try again.");
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(button('Start tracking with 1 competitor')!.disabled).toBe(false);
    expect(db.log).toEqual([]);

    finishSetup.mockRejectedValueOnce(new Error('An error occurred in the Server Components'));
    await act(async () => button('Start tracking with 1 competitor')!.click());
    expect(toast.error).toHaveBeenLastCalledWith("We couldn't finish setup. Please try again.");
  });

  it('says a paid plan is active, with no free trial in the words', async () => {
    db.org = { subscription_status: 'active', plan: 'growth' };
    db.onboarded = false;
    db.ownBrand = true;
    db.promptSets = [{ id: 's1' }];
    await render();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(container.querySelector('[data-slot="tracking-starts"]')?.textContent).toBe(
      'Your plan is active. Tracking starts as soon as you finish, and the first answers arrive within minutes.',
    );
  });

  describe('"Manage your plan"', () => {
    const link = () => container.querySelector<HTMLAnchorElement>('[data-slot="manage-plan"]');
    afterEach(() => {
      document.cookie = 'ansvisor_setup_deferred=; path=/; max-age=0';
    });

    it('offers its admin Billing first: setup put off for half an hour, then Billing opens', async () => {
      await render();
      expect(text()).toContain('Set up your brand');
      // One way on in the card: no hint list under the description, and the
      // link sits under the plan in the card's top right, not under the steps.
      expect(text()).not.toContain('What industry are you in?');
      expect(text()).not.toContain('Who is your target audience?');
      const badge = container.querySelector('[data-slot="plan-badge"]')!;
      expect(badge.textContent).toContain('7-day free trial');
      // A trial with a card: the pill is a plain label, with no (i) and no
      // limits to open; the only icon is the link's arrow.
      expect(badge.querySelector('button')).toBeNull();
      expect(badge.querySelectorAll('svg')).toHaveLength(1);
      expect(link()!.querySelector('svg')).not.toBeNull();
      expect(badge.contains(link())).toBe(true);
      expect(link()?.textContent).toBe('Manage your plan');
      expect(link()?.getAttribute('href')).toBe('/dashboard/settings/billing');
      expect(document.cookie).not.toContain('ansvisor_setup_deferred');

      vi.stubGlobal('location', { href: '', protocol: 'http:' });
      await act(async () => link()!.click());
      expect(document.cookie).toContain('ansvisor_setup_deferred=1');
      expect(window.location.href).toBe('/dashboard/settings/billing');
      expect(track).toHaveBeenCalledWith('onboarding_manage_plan_opened', {
        step: 1,
        setup_after_purchase: true,
      });
    });

    it('stays on every setup step, a resumed one too', async () => {
      db.onboarded = false;
      db.ownBrand = true;
      db.promptSets = [{ id: 's1' }];
      await render();
      expect(text()).toContain('Who do you want to beat in AI answers?');
      expect(link()?.textContent).toBe('Manage your plan');
    });

    // The pill itself opens a trial without a card's limits, with an (i) in
    // it, and no "Limited usage" line under it (owner, 12 Dec 2026).
    it("opens a trial without a card's limits from its pill, with the way to Billing among them", async () => {
      db.org = {
        subscription_status: 'trialing',
        plan: 'growth',
        trial_without_card: true,
        no_card_trial_plan: 'growth',
      };
      await render();
      const badge = container.querySelector('[data-slot="plan-badge"]')!;
      expect(badge.textContent).toBe('7-day free trial');
      expect(badge.textContent).not.toContain('Limited usage');
      const pill = badge.querySelector<HTMLButtonElement>('[data-slot="trial-limits"]')!;
      expect(pill.tagName).toBe('BUTTON');
      expect(pill.textContent).toBe('7-day free trial');
      expect(pill.getAttribute('aria-label')).toBe('7-day free trial: see what it includes');
      expect(pill.querySelector('svg')).not.toBeNull();
      expect(link()).toBeNull();
      expect(document.body.textContent).not.toContain('Your free trial includes');
      await act(async () => pill.click());
      expect(document.body.textContent).toContain('Your free trial includes');
      expect(document.body.textContent).toContain('50 prompts');
      expect(document.body.textContent).toContain('1 brand');
      expect(document.body.textContent).toContain('ChatGPT, Gemini, and Google AI Overviews');
      expect(document.querySelector('[data-slot="manage-plan"]')?.textContent).toBe(
        'Manage your plan',
      );
    });

    it('names a paid plan, with no trial in the words', async () => {
      db.org = { subscription_status: 'active', plan: 'growth' };
      await render();
      const badge = container.querySelector('[data-slot="plan-badge"]')!;
      expect(badge.textContent).toContain('Growth plan');
      expect(badge.textContent).not.toContain('trial');
      expect(badge.querySelector('[data-slot="trial-limits"]')).toBeNull();
      expect(badge.contains(link())).toBe(true);
    });

    it('is not offered to a manager, who cannot change the plan', async () => {
      db.role = 'manager';
      await render();
      expect(text()).toContain('Set up your brand');
      expect(link()).toBeNull();
    });
  });

  // The AI Traffic snippet is no setup step (owner, 2026-12-10): nobody adds a
  // site's code before they have seen the product. It waits in AI Traffic and
  // the brand's Settings.
  describe('no snippet step', () => {
    beforeEach(() => {
      db.onboarded = false;
      db.ownBrand = true;
      db.orgBrandCount = 1;
      db.promptSets = [{ id: 's1' }];
      // The brand has a tracking code, as every brand does.
      db.trackingCode = 'abc123';
    });

    it('lands on the dashboard with the run at Finish, the last of four steps', async () => {
      await render();
      expect(text()).toContain('Who do you want to beat in AI answers?');
      expect(stepDots()).toHaveLength(4);
      expect(stepDots().findIndex((li) => li.getAttribute('aria-current') === 'step')).toBe(3);
      vi.stubGlobal('location', { href: '' });
      await act(async () => button('Start tracking with 1 competitor')!.click());
      expect(finishSetup).toHaveBeenCalledWith('b1');
      expect(window.location.href).toBe('/dashboard?jobId=job1');
      expect(toast.success).toHaveBeenCalledWith(
        'Setup complete! Your first tracking is starting.',
      );
      expect(container.querySelector('pre')).toBeNull();
      expect(vi.mocked(track).mock.calls.some(([, props]) => (props?.step as number) > 6)).toBe(
        false,
      );
    });

    it('lands without a job when no run could be started', async () => {
      finishSetup.mockResolvedValueOnce({ ok: true, jobId: null });
      await render();
      vi.stubGlobal('location', { href: '' });
      await act(async () => button('Start tracking with 1 competitor')!.click());
      expect(window.location.href).toBe('/dashboard');
    });

    it('sends someone who left on the old snippet screen to the dashboard', async () => {
      // Finish ran before the snippet screen: onboarded, the competitors saved
      // and the first run started. Opening setup again goes on to the dashboard.
      db.onboarded = true;
      db.competitors = [{ id: 'c1' }];
      db.runs = [{ id: 'r1' }];
      const push = vi.spyOn(stable.router, 'push');
      await render();
      expect(push).toHaveBeenCalledWith('/dashboard');
      expect(text()).not.toContain('Who do you want to beat in AI answers?');
      expect(container.querySelector('pre')).toBeNull();
    });

    it('is not part of a self-hosted setup either, which lands on the dashboard', async () => {
      vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
      vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://aeo.example.test');
      db.org = null;
      await render();
      expect(stepDots()).toHaveLength(4);
      vi.stubGlobal('location', { href: '' });
      await act(async () => button('Start tracking with 1 competitor')!.click());
      expect(finishSetup).not.toHaveBeenCalled();
      expect(window.location.href).toBe('/dashboard');
    });
  });

  it.each([
    ['the organization has a brand of its own', () => (db.orgBrandCount = 1)],
    ['the person is an analyst', () => (db.role = 'analyst')],
    ['the brands could not be counted', () => (db.orgBrandCount = null)],
  ])('sends someone onboarded to the dashboard, as before, when %s', async (_, given) => {
    given();
    const push = vi.spyOn(stable.router, 'push');
    await render();
    expect(push).toHaveBeenCalledWith('/dashboard');
    expect(
      vi.mocked(track).mock.calls.some(([, props]) => props && 'setup_after_purchase' in props),
    ).toBe(false);
  });
});

describe('setup in two steps', () => {
  const steps = () =>
    [...container.querySelectorAll('[data-slot="setup-steps"] > li')].map((li) => li.textContent);
  async function type(id: string, value: string) {
    const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  /** Step 1 filled in and done. */
  async function toCompetitors() {
    await render();
    await type('brandName', 'Acme');
    await type('website', 'acme.com');
    expect(text()).toContain('Ready: next, your competitors');
    await act(async () => button('Continue')!.click());
    await act(async () => {});
  }

  beforeEach(() => {
    flow.twoSteps = true;
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ trialAvailable: false, trialDays: 7 })),
    );
    db.org = { subscription_status: 'trialing', plan: 'growth' };
    db.ownBrand = false;
    db.orgBrandCount = 0;
    finishSetup.mockResolvedValue({ ok: true, jobId: null });
    createBrand.mockResolvedValue({
      brand: {
        id: 'b1',
        organizationId: 'org-1',
        name: 'Acme',
        slug: 'acme',
        domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
      },
    });
    setup.suggestTopics.mockResolvedValue({ topics: ['Espresso', 'Grinders'] });
    setup.suggestCompetitors.mockResolvedValue({
      competitors: [{ name: 'Rival', domain: 'rival.com' }],
      isEcommerce: false,
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('goes from the brand to its competitors, saves the topics behind them, and ends on the suggestions', async () => {
    await toCompetitors();
    expect(steps()).toHaveLength(2);
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(createTopics).toHaveBeenCalledWith('b1', ['Espresso', 'Grinders']);
    expect(setup.generatePromptsFromTopics).not.toHaveBeenCalled();
    expect(container.querySelector('[data-slot="tracking-starts"]')?.textContent).toContain(
      'Tracking starts with the first prompt you pick',
    );

    vi.stubGlobal('location', { href: '' });
    await act(async () => button('See your prompt ideas')!.click());
    // No prompt yet: no run of nothing. The first prompt picked starts it.
    expect(finishSetup).toHaveBeenCalledWith('b1', { startTracking: false });
    expect(window.location.href).toBe('/dashboard/prompts/suggestions?welcome=1');
    expect(track).toHaveBeenCalledWith('onboarding_finished', {
      paid: true,
      setup_after_purchase: true,
      setup_flow: 'two_steps',
    });
  });

  it('goes on to the Topics step, saving nothing, when no topic could be suggested', async () => {
    setup.suggestTopics.mockRejectedValue(new Error('down'));
    await toCompetitors();
    await act(async () => button('See your prompt ideas')!.click());
    expect(finishSetup).not.toHaveBeenCalled();
    expect(text()).toContain('Find the topics your customers ask AI about');
    expect(steps()).toHaveLength(4);
  });

  it('resumes on the competitors, with the topics suggested only when none are saved', async () => {
    db.ownBrand = true;
    db.orgBrandCount = 1;
    await render();
    expect(text()).toContain('Who do you want to beat in AI answers?');
    expect(setup.suggestTopics).not.toHaveBeenCalled();

    act(() => root.unmount());
    root = createRoot(container);
    getTopics.mockResolvedValueOnce([]);
    await render();
    expect(setup.suggestTopics).toHaveBeenCalledOnce();
    expect(createTopics).toHaveBeenCalledWith('b1', ['Espresso', 'Grinders']);
  });

  it('keeps the four steps for prompts saved already, or brought from another tool', async () => {
    db.ownBrand = true;
    db.orgBrandCount = 1;
    db.promptSets = [{ id: 's1' }];
    await render();
    expect(steps()).toHaveLength(4);

    act(() => root.unmount());
    root = createRoot(container);
    db.promptSets = [];
    db.fromTool = 'profound';
    await render();
    expect(steps()).toHaveLength(4);
  });

  it('ends a self-hosted setup on the suggestions too, with no run started', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    db.org = null;
    await toCompetitors();
    vi.stubGlobal('location', { href: '' });
    await act(async () => button('See your prompt ideas')!.click());
    const { triggerTrackingCheck } = await import('@/lib/actions/tracking');
    expect(triggerTrackingCheck).not.toHaveBeenCalled();
    expect(window.location.href).toBe('/dashboard/prompts/suggestions?welcome=1');
  });
});
