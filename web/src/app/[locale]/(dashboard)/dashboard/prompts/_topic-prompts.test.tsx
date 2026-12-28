import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { Brand, Topic } from '@/types';

/**
 * Generate by topic on Prompt Suggestions (moved from the brand's Manage
 * prompts page): the brand's topics, every one picked to start, each with
 * how many prompts it tracks; 25, 50, 100 or 250 prompts in all, up to the
 * plan's most a time (the API shares them among the topics and writes other
 * angles than the tracked prompts); the prompts
 * listed by topic, ticked and editable; Add selected saves the ticked ones
 * under their topic, with the plan's engines and the brand's location, and
 * keeps the unticked ones as suggestions; Regenerate and Dismiss. For
 * admins and managers only.
 */

const topicActions = vi.hoisted(() => ({ getTopics: vi.fn(), getPromptCountByTopic: vi.fn() }));
const rules = vi.hoisted(() => ({
  getPromptRules: vi.fn(async (): Promise<string[]> => []),
  setPromptRules: vi.fn(),
}));
vi.mock('@/lib/actions/prompt-rules', () => rules);
vi.mock('@/lib/actions/topic', () => topicActions);
const promptActions = vi.hoisted(() => ({ importPrompts: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => promptActions);
const suggestionActions = vi.hoisted(() => ({
  keepTopicPrompts: vi.fn(),
  getWritingUsage: vi.fn(async () => null),
}));
vi.mock('@/lib/actions/prompt-suggestions', () => suggestionActions);
const setup = vi.hoisted(() => {
  class SetupDailyLimitError extends Error {}
  class WritingRefusedError extends Error {}
  return { generateTopicTotal: vi.fn(), SetupDailyLimitError, WritingRefusedError };
});
vi.mock('@/lib/ai-brand-setup', () => setup);
const GROWTH = { planId: 'growth', allowedModelIds: [], limits: { max_prompts: 250 } };
const planContext = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => planContext.value,
}));
const viewer = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: viewer.canManage }),
}));
const brand: Brand = {
  id: 'b1',
  organizationId: 'o1',
  name: 'Acme',
  slug: 'acme',
  industry: 'Coffee',
  description: 'Coffee subscriptions',
  region: 'GB',
  language: 'en',
  shoppingModeEnabled: false,
  isActive: true,
  domains: [{ id: 'd1', brandId: 'b1', domain: 'acme.com', isPrimary: true }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) =>
    select({ activeBrandId: 'b1', brands: [brand] }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

const { GenerateByTopic } = await import('./_topic-prompts');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const topic = (id: string, name: string): Topic => ({
  id,
  brandId: 'b1',
  name,
  isActive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
});
const TOPICS = [topic('t1', 'Coffee'), topic('t2', 'Tea'), topic('t3', 'Mugs')];

interface Ask {
  topicIds: string[];
  total: number;
  stage: string;
}

/** The API's answer: five for each topic, whatever the total (repeats left out). */
const written =
  (prefix = 'best') =>
  async (_brandId: string, { topicIds }: Ask) =>
    topicIds.map((id) => {
      const name = TOPICS.find((entry) => entry.id === id)!.name;
      return {
        topicId: id,
        topic: name,
        prompts: Array.from(
          { length: 5 },
          (_, i) => `${prefix} ${name.toLowerCase()} idea ${i + 1}`,
        ),
        stages: [] as string[],
      };
    });

const group = (topicId: string, name: string, prompts: string[], stages: string[] = []) => ({
  topicId,
  topic: name,
  prompts,
  stages,
});

/** How many prompts each topic tracks, as the action reads them. */
const SIZES: Record<string, number> = { t1: 212, t2: 5, t3: 1 };

let container: HTMLDivElement;
let root: Root;
let isLocked = false;
const openUpgrade = vi.fn();
const onAdded = vi.fn();
const onKept = vi.fn();
const onNoTopics = vi.fn();
// The plan's prompt locations left, as the Suggestions card reads them.
let roomLeft: number | null = null;

/** The card's opener, as the Suggestions card has it. */
function Harness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open picker
      </button>
      <GenerateByTopic
        brandId="b1"
        open={open}
        onOpenChange={setOpen}
        roomLeft={roomLeft}
        onAdded={onAdded}
        onKept={onKept}
        onNoTopics={onNoTopics}
      />
    </>
  );
}

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <Harness />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}

const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const dialog = () => document.querySelector('[role="dialog"]');
const review = () => container.querySelector<HTMLElement>('[data-topic-prompts]');
const reviewBoxes = () => [...(review()?.querySelectorAll<HTMLElement>('[role="checkbox"]') ?? [])];
const reviewTexts = () => [...(review()?.querySelectorAll('li p') ?? [])].map((p) => p.textContent);

function type(input: HTMLInputElement, value: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setValue.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The picker's Generate button, which says how many prompts it asks for. */
const generateButton = () =>
  [...(dialog()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) =>
    /^(Generate \d+ prompts?|Generating…)$/.test(b.textContent?.trim() ?? ''),
  );
const countButton = (count: number) =>
  [...(dialog()?.querySelectorAll<HTMLButtonElement>('[aria-pressed]') ?? [])].find(
    (b) => b.textContent === String(count),
  );
const sizes = () =>
  [...(dialog()?.querySelectorAll('[data-topic-size]') ?? [])].map((s) => s.textContent);

async function generate() {
  await render();
  await act(async () => generateButton()!.click());
}

beforeEach(() => {
  vi.clearAllMocks();
  isLocked = false;
  roomLeft = null;
  planContext.value = GROWTH;
  viewer.canManage = true;
  topicActions.getTopics.mockResolvedValue(TOPICS);
  topicActions.getPromptCountByTopic.mockImplementation(
    async (_brandId: string, id: string) => SIZES[id] ?? 0,
  );
  setup.generateTopicTotal.mockImplementation(written());
  promptActions.importPrompts.mockImplementation(async (_brandId: string, rows: unknown[]) => ({
    importedIdx: rows.map((_, i) => i),
    promptIds: rows.map((_, i) => `p${i}`),
    analysisStarted: true,
  }));
  // Each kept as a suggestion of its own.
  suggestionActions.keepTopicPrompts.mockImplementation(
    async (_brandId: string, prompts: { text: string }[]) => ({
      ok: true,
      added: prompts.length,
      suggestions: prompts.map((p, i) => ({ id: `k${i}`, suggestedText: p.text })),
    }),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

describe('Generate by topic — picking topics', () => {
  it('lists the brand’s topics, every one picked, and says how many prompts that makes', async () => {
    await render();
    expect(dialog()?.textContent).toContain('Generate prompts by topic');
    const boxes = [...dialog()!.querySelectorAll<HTMLElement>('[role="checkbox"]')];
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true']);
    // Each box has its topic as its label, with how many prompts it tracks.
    expect(boxes.map((b) => document.querySelector(`label[for="${b.id}"]`)?.textContent)).toEqual([
      'Coffee212 prompts',
      'Tea5 prompts',
      'Mugs1 prompt',
    ]);
    expect(dialog()!.textContent).toContain('3 topics picked · 25 prompts · 8–9 a topic');
    expect(generateButton()!.textContent).toBe('Generate 25 prompts');
    await act(async () => boxes[2].click());
    expect(dialog()!.textContent).toContain('2 topics picked · 25 prompts · 12–13 a topic');
    expect(generateButton()!.textContent).toBe('Generate 25 prompts');
  });

  it('reads each topic’s size for the brand, and shows none it couldn’t read', async () => {
    topicActions.getPromptCountByTopic.mockImplementation(async (_brandId: string, id: string) => {
      if (id === 't2') throw new Error('boom');
      return SIZES[id];
    });
    await render();
    expect(topicActions.getPromptCountByTopic.mock.calls).toEqual([
      ['b1', 't1'],
      ['b1', 't2'],
      ['b1', 't3'],
    ]);
    expect(sizes()).toEqual(['212 prompts', '1 prompt']);
  });

  it('asks for 25, 50 or 100 prompts in all on Growth, 25 to start, shared among the topics', async () => {
    await render();
    expect(
      [25, 50, 100, 250].map((n) => [
        countButton(n)!.getAttribute('aria-pressed'),
        countButton(n)!.disabled,
      ]),
    ).toEqual([
      ['true', false],
      ['false', false],
      ['false', false],
      ['false', true],
    ]);
    await act(async () => countButton(100)!.click());
    expect(countButton(100)!.getAttribute('aria-pressed')).toBe('true');
    expect(dialog()!.textContent).toContain('3 topics picked · 100 prompts · 33–34 a topic');

    const mugs = [...dialog()!.querySelectorAll<HTMLElement>('[role="checkbox"]')][2];
    await act(async () => mugs.click());
    expect(dialog()!.textContent).toContain('2 topics picked · 100 prompts · 50 a topic');
    await act(async () => generateButton()!.click());
    expect(setup.generateTopicTotal).toHaveBeenCalledExactlyOnceWith('b1', {
      topicIds: ['t1', 't2'],
      total: 100,
      stage: 'balanced',
    });
    expect(review()!.textContent).toContain(
      'Up to 100 new prompts for the topics you picked, none repeating what you already track.',
    );
    // Regenerate asks for the same.
    await act(async () => button('Regenerate')!.click());
    expect(setup.generateTopicTotal.mock.calls[1]).toEqual(setup.generateTopicTotal.mock.calls[0]);
  });

  it('offers what the plan writes at a time: 50 on Starter and in a trial, all on Enterprise', async () => {
    const offered = async (plan: Record<string, unknown>) => {
      planContext.value = plan;
      await render();
      const open = [25, 50, 100, 250].filter((n) => !countButton(n)!.disabled);
      act(() => root.unmount());
      root = createRoot(container);
      return open;
    };
    expect(await offered({ planId: 'starter', limits: { max_prompts: 50 } })).toEqual([25, 50]);
    expect(await offered({ ...GROWTH, noCardTrial: true })).toEqual([25, 50]);
    expect(await offered({ planId: 'enterprise', limits: { max_prompts: 2600 } })).toEqual([
      25, 50, 100, 250,
    ]);
  });

  it('says who gets them when more topics are picked than prompts asked for', async () => {
    const many = Array.from({ length: 30 }, (_, i) => topic(`m${i}`, `Topic ${i}`));
    topicActions.getTopics.mockResolvedValue(many);
    await render();
    expect(dialog()!.textContent).toContain('30 topics picked · 25 prompts · Mixed');
    expect(dialog()!.textContent).toContain('The topics that track the fewest prompts get them.');
    await act(async () => countButton(50)!.click());
    expect(dialog()!.textContent).not.toContain('The topics that track the fewest');
  });

  it('asks for the funnel stage picked, Mixed to start, and labels each prompt with its stage', async () => {
    setup.generateTopicTotal.mockImplementation(async (_brandId: string, { topicIds }: Ask) =>
      topicIds.map((id) =>
        group(
          id,
          id,
          Array.from({ length: 5 }, (_, i) => `${id} idea ${i + 1}`),
          ['learn', 'compare', 'compare', 'choose', 'choose'],
        ),
      ),
    );
    await render();
    const stageButtons = () => [
      ...(dialog()?.querySelectorAll<HTMLButtonElement>(
        '[data-slot="topic-prompts-stage"] [aria-pressed]',
      ) ?? []),
    ];
    // No stage-less choice: Mixed first and picked, then each stage alone.
    expect(stageButtons().map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['Mixed', 'true'],
      ['Learn · TOFU', 'false'],
      ['Compare · MOFU', 'false'],
      ['Choose · BOFU', 'false'],
    ]);
    expect(dialog()!.textContent).toContain('An equal share of each stage');
    expect(dialog()!.textContent).toContain('3 topics picked · 25 prompts · 8–9 a topic · Mixed');

    await act(async () => stageButtons()[1].click());
    expect(dialog()!.textContent).toContain(
      '3 topics picked · 25 prompts · 8–9 a topic · Learn · TOFU',
    );
    await act(async () => stageButtons()[0].click());
    await act(async () => generateButton()!.click());
    expect(setup.generateTopicTotal).toHaveBeenCalledExactlyOnceWith('b1', {
      topicIds: ['t1', 't2', 't3'],
      total: 25,
      stage: 'balanced',
    });
    // Each prompt wears its stage, and the list says how they fell.
    const firstTopic = review()!.querySelectorAll('ul')[0];
    expect(
      [...firstTopic.querySelectorAll('li [data-stage]')].map((badge) => badge.textContent),
    ).toEqual(['Learn', 'Compare', 'Compare', 'Choose', 'Choose']);
    expect(review()!.querySelector('[data-stage-mix]')?.textContent).toBe(
      '15 prompts:Learn · 3Compare · 6Choose · 6',
    );
    // Regenerate asks for the same stage.
    await act(async () => button('Regenerate')!.click());
    expect(setup.generateTopicTotal.mock.calls[1][1]).toMatchObject({ stage: 'balanced' });
    // Added, each prompt keeps its stage (prompts.funnel_stage, 00610).
    await act(async () => button('Add selected (15)')!.click());
    const rows = promptActions.importPrompts.mock.calls[0][1];
    expect(rows.slice(0, 5).map((r: { funnelStage?: string }) => r.funnelStage)).toEqual([
      'learn',
      'compare',
      'compare',
      'choose',
      'choose',
    ]);
  });

  it('says what the prompts asked for would use of the prompt locations left', async () => {
    roomLeft = 40;
    await render();
    const line = () => dialog()!.querySelector('[data-prompt-room]')?.textContent;
    expect(line()).toBe('Uses 25 of your 40 prompt locations left');
    await act(async () => countButton(50)!.click());
    expect(line()).toBe(
      'Uses 50 of your 40 prompt locations left · 40 go now · 10 wait, plan full',
    );
  });

  it('says so when every prompt written repeats a tracked one', async () => {
    setup.generateTopicTotal.mockResolvedValue([]);
    await generate();
    expect(toast.error).toHaveBeenCalledWith(
      'Every prompt written repeats one you already track. Try again, or pick other topics.',
    );
    expect(review()).toBeNull();
    expect(dialog()).not.toBeNull();
  });

  it('asks for the picked topics only, by their ids', async () => {
    await render();
    const mugs = [...dialog()!.querySelectorAll<HTMLElement>('[role="checkbox"]')][2];
    await act(async () => mugs.click());
    await act(async () => generateButton()!.click());
    expect(setup.generateTopicTotal).toHaveBeenCalledExactlyOnceWith('b1', {
      topicIds: ['t1', 't2'],
      total: 25,
      stage: 'balanced',
    });
    // The picker closes; the prompts wait for review where the suggestions are.
    expect(dialog()).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(
      '10 prompts written: review them at the top of the suggestions.',
    );
  });

  it('can’t generate with no topic picked', async () => {
    await render();
    await act(async () => button('Clear all')!.click());
    expect(generateButton()!.disabled).toBe(true);
    expect(dialog()!.textContent).toContain('0 topics picked · 0 prompts');
  });

  it('asks for a topic first on a brand without one, with nothing to generate', async () => {
    topicActions.getTopics.mockResolvedValue([]);
    await render();
    expect(dialog()!.textContent).toContain('Add a topic first');
    expect(generateButton()).toBeUndefined();
  });

  it('says when the day’s prompt ideas are used up, and lists nothing', async () => {
    setup.generateTopicTotal.mockRejectedValue(
      new setup.SetupDailyLimitError('Failed to generate prompts'),
    );
    await generate();
    expect(toast.error).toHaveBeenCalledWith(
      "You've used today's prompt ideas. Try again tomorrow, or add prompts yourself.",
    );
    expect(review()).toBeNull();
    // The picker stays open to try again later.
    expect(dialog()).not.toBeNull();
  });

  it('says a failed generation in plain words', async () => {
    setup.generateTopicTotal.mockRejectedValue(new Error('Failed to generate prompts'));
    await generate();
    expect(toast.error).toHaveBeenCalledWith("Couldn't generate prompts. Try again.");
    expect(review()).toBeNull();
  });

  it('shows nothing to those who can’t add prompts', async () => {
    viewer.canManage = false;
    await render();
    expect(dialog()).toBeNull();
    expect(container.textContent).toBe('open picker');
  });
});

describe('Generate by topic — reviewing what was written', () => {
  it('groups the prompts by topic, 5 each to start, every one ticked', async () => {
    await generate();
    expect(review()!.querySelector('h3')!.textContent).toBe('Generated for Coffee, Tea, Mugs');
    expect([...review()!.querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
      'Coffee',
      'Tea',
      'Mugs',
    ]);
    expect(reviewBoxes()).toHaveLength(15);
    expect(reviewBoxes().every((b) => b.getAttribute('aria-checked') === 'true')).toBe(true);
    expect(reviewBoxes()[0].getAttribute('aria-label')).toBe('Include “best coffee idea 1”');
    expect(button('Add selected (15)')).toBeDefined();
  });

  it('says what Add selected uses of the prompt locations left, and what waits (UX-01)', async () => {
    roomLeft = 10;
    await generate();
    const line = () => review()!.querySelector('[data-prompt-room]')?.textContent;
    expect(line()).toBe('Uses 15 of your 10 prompt locations left · 10 go now · 5 wait, plan full');

    await act(async () => reviewBoxes()[0].click());
    expect(line()).toBe('Uses 14 of your 10 prompt locations left · 10 go now · 4 wait, plan full');
  });

  it('says only what it uses when the ticked ones fit, and nothing on an unlimited plan', async () => {
    roomLeft = 40;
    await generate();
    expect(review()!.querySelector('[data-prompt-room]')?.textContent).toBe(
      'Uses 15 of your 40 prompt locations left',
    );

    act(() => root.unmount());
    root = createRoot(container);
    roomLeft = null;
    await generate();
    expect(review()!.querySelector('[data-prompt-room]')).toBeNull();
  });

  it('adds the ticked ones, as edited, under their topic with the plan’s engines and the brand’s location', async () => {
    planContext.value = { planId: 'starter', allowedModelIds: [] };
    await generate();
    // Untick Tea's first, and edit Coffee's second.
    await act(async () => reviewBoxes()[5].click());
    await act(async () => button('Edit “best coffee idea 2” before adding')!.click());
    const input = review()!.querySelector<HTMLInputElement>('input')!;
    await act(async () => type(input, '  best   decaf coffee beans  '));
    await act(async () => input.form!.requestSubmit());
    expect(reviewTexts()[1]).toBe('best decaf coffee beansEdited');

    await act(async () => button('Add selected (14)')!.click());
    expect(promptActions.importPrompts).toHaveBeenCalledOnce();
    const [brandId, rows] = promptActions.importPrompts.mock.calls[0];
    expect(brandId).toBe('b1');
    expect(rows).toHaveLength(14);
    expect(rows[1]).toEqual({
      idx: 1,
      text: 'best decaf coffee beans',
      topic: 'Coffee',
      topicId: 't1',
      platforms: ['chatgpt-web', 'gemini-web'],
      models: [],
      regions: ['GB'],
    });
    expect(rows.map((r: { topic: string }) => r.topic)).toEqual([
      ...Array(5).fill('Coffee'),
      ...Array(4).fill('Tea'),
      ...Array(5).fill('Mugs'),
    ]);
    expect(rows.some((r: { text: string }) => r.text === 'best tea idea 1')).toBe(false);

    // Saved: the list goes, the page reads its prompts again, and it says so.
    expect(review()).toBeNull();
    expect(onAdded).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenLastCalledWith('14 prompts added to your tracked list', {
      description: 'Tracking them now.',
    });
  });

  it('keeps the ones left unticked as suggestions, under their topic and with their stage', async () => {
    setup.generateTopicTotal.mockResolvedValue([
      group('t1', 'Coffee', ['best coffee idea 1', 'best coffee idea 2']),
      group('t2', 'Tea', ['best tea idea 1'], ['choose']),
      group('t3', 'Mugs', ['best mug idea 1']),
    ]);
    await generate();
    // Untick Coffee's second and Tea's only one.
    await act(async () => reviewBoxes()[1].click());
    await act(async () => reviewBoxes()[2].click());

    await act(async () => button('Add selected (2)')!.click());

    expect(suggestionActions.keepTopicPrompts).toHaveBeenCalledExactlyOnceWith('b1', [
      { text: 'best coffee idea 2', topicId: 't1', topic: 'Coffee' },
      { text: 'best tea idea 1', topicId: 't2', topic: 'Tea', stage: 'choose' },
    ]);
    expect(onKept).toHaveBeenCalledExactlyOnceWith([
      { id: 'k0', suggestedText: 'best coffee idea 2' },
      { id: 'k1', suggestedText: 'best tea idea 1' },
    ]);
    expect(toast.info).toHaveBeenCalledWith(
      "The 2 prompts you didn't tick are kept in Suggestions",
    );
  });

  it('keeps nothing when every one is ticked', async () => {
    await generate();
    await act(async () => button('Add selected (15)')!.click());
    expect(suggestionActions.keepTopicPrompts).not.toHaveBeenCalled();
  });

  it('keeps nothing when nothing could be added: the list stays as it was', async () => {
    promptActions.importPrompts.mockResolvedValue({
      importedIdx: [],
      promptIds: [],
      analysisStarted: false,
    });
    await generate();
    await act(async () => reviewBoxes()[0].click());
    await act(async () => button('Add selected (14)')!.click());
    expect(suggestionActions.keepTopicPrompts).not.toHaveBeenCalled();
  });

  it('says nothing more when the unticked ones could not be kept', async () => {
    suggestionActions.keepTopicPrompts.mockResolvedValue({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    await generate();
    await act(async () => reviewBoxes()[0].click());
    await act(async () => button('Add selected (14)')!.click());
    expect(suggestionActions.keepTopicPrompts).toHaveBeenCalledOnce();
    expect(onKept).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalled();
  });

  it('names each prompt’s topic by its id, so a topic renamed since generating keeps them', async () => {
    await generate();
    // Coffee is renamed Espresso, and Tea renamed Coffee, while the list waits.
    topicActions.getTopics.mockResolvedValue([
      topic('t1', 'Espresso'),
      topic('t2', 'Coffee'),
      topic('t3', 'Mugs'),
    ]);
    await act(async () => button('Add selected (15)')!.click());
    const rows = promptActions.importPrompts.mock.calls[0][1];
    // The server files them by id, under the topic's name now; the name it had goes along.
    expect(rows.map((r: { topicId?: string }) => r.topicId)).toEqual([
      ...Array(5).fill('t1'),
      ...Array(5).fill('t2'),
      ...Array(5).fill('t3'),
    ]);
    expect(rows[0]).toMatchObject({ topic: 'Coffee', topicId: 't1' });
  });

  it('names the topic by its name only when it has no id', async () => {
    topicActions.getTopics.mockResolvedValue([topic('', 'Coffee')]);
    setup.generateTopicTotal.mockResolvedValue([group('', 'Coffee', ['best coffee idea 1'])]);
    await generate();
    await act(async () => button('Add selected (1)')!.click());
    const [row] = promptActions.importPrompts.mock.calls[0][1];
    expect(row).toMatchObject({ text: 'best coffee idea 1', topic: 'Coffee' });
    expect(row).not.toHaveProperty('topicId');
  });

  it('Esc drops an edit, keeping the text as written', async () => {
    await generate();
    await act(async () => button('Edit “best coffee idea 1” before adding')!.click());
    const input = review()!.querySelector<HTMLInputElement>('input')!;
    await act(async () => type(input, 'something else'));
    await act(async () =>
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    );
    expect(review()!.querySelector('input')).toBeNull();
    expect(reviewTexts()[0]).toBe('best coffee idea 1');
  });

  it('says which were already tracked, and those waiting (plan full)', async () => {
    promptActions.importPrompts.mockResolvedValue({
      importedIdx: [0, 1, 2],
      promptIds: ['p0', 'p1', 'p2'],
      waitingIdx: [2],
      analysisStarted: true,
    });
    await generate();
    await act(async () => button('Add selected (15)')!.click());
    // Past the plan's limit: the waiting toast, as every other add says it.
    expect(toast.warning).toHaveBeenCalledWith('2 added, 1 waiting · plan full', expect.anything());
    expect(toast.success).not.toHaveBeenCalledWith(
      expect.stringContaining('added'),
      expect.anything(),
    );

    promptActions.importPrompts.mockResolvedValue({
      importedIdx: [0, 1],
      promptIds: ['p0', 'p1'],
      analysisStarted: false,
    });
    await act(async () => button('open picker')!.click());
    await act(async () => {});
    await act(async () => generateButton()!.click());
    await act(async () => button('Add selected (15)')!.click());
    expect(toast.success).toHaveBeenLastCalledWith(
      '2 prompts added · 13 not added: already tracked',
      { description: 'They get their first answers with the next tracking run.' },
    );
  });

  it('keeps the list when nothing could be added, or the save failed', async () => {
    promptActions.importPrompts.mockResolvedValue({
      importedIdx: [],
      promptIds: [],
      analysisStarted: false,
    });
    await generate();
    await act(async () => button('Add selected (15)')!.click());
    expect(toast.error).toHaveBeenCalledWith(
      'Nothing was added: these prompts are already tracked.',
    );
    expect(review()).not.toBeNull();

    promptActions.importPrompts.mockResolvedValue({
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    await act(async () => button('Add selected (15)')!.click());
    expect(onNoTopics).toHaveBeenCalledOnce();
    expect(review()).not.toBeNull();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('Regenerate asks again for the same topics and replaces the list', async () => {
    await render();
    const tea = [...dialog()!.querySelectorAll<HTMLElement>('[role="checkbox"]')][1];
    await act(async () => tea.click());
    await act(async () => generateButton()!.click());
    setup.generateTopicTotal.mockImplementation(written('top'));
    await act(async () => button('Regenerate')!.click());
    expect(setup.generateTopicTotal).toHaveBeenCalledTimes(2);
    expect(setup.generateTopicTotal.mock.calls[1][1].topicIds).toEqual(['t1', 't3']);
    expect(reviewTexts()[0]).toBe('top coffee idea 1');
    expect(reviewBoxes()).toHaveLength(10);
  });

  it('Dismiss drops the list, saving nothing', async () => {
    await generate();
    await act(async () => reviewBoxes()[0].click());
    await act(async () => button('Dismiss')!.click());
    expect(review()).toBeNull();
    expect(promptActions.importPrompts).not.toHaveBeenCalled();
    expect(suggestionActions.keepTopicPrompts).not.toHaveBeenCalled();
  });

  it('leaves out prompts under a topic the brand doesn’t have', async () => {
    setup.generateTopicTotal.mockResolvedValue([
      group('t1', 'Coffee', ['best coffee idea 1']),
      group('other', 'Something else', ['stray idea']),
    ]);
    await generate();
    expect(reviewTexts()).toEqual(['best coffee idea 1']);
    await act(async () => button('Add selected (1)')!.click());
    expect(promptActions.importPrompts.mock.calls[0][1]).toEqual([
      expect.objectContaining({ text: 'best coffee idea 1', topic: 'Coffee' }),
    ]);
  });

  it('opens the upgrade dialog from Add selected and Regenerate once the plan has ended', async () => {
    await generate();
    isLocked = true;
    await render();
    await act(async () => button('Add selected (15)')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Adding prompts needs a plan');
    await act(async () => button('Regenerate')!.click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Generating prompts needs a plan');
    expect(promptActions.importPrompts).not.toHaveBeenCalled();
    expect(setup.generateTopicTotal).toHaveBeenCalledOnce();
  });
});
