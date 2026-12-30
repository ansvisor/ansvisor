import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { QueryFanoutData } from '@/lib/actions/fanout';
import { emptyHeaders } from '@/lib/a11y-checks';

/**
 * Track on the Query Fan-out tab adds the sub-query as a tracked prompt; on
 * a read-only workspace (plan not active) it opens the upgrade dialog
 * instead, and the intents aren't asked for.
 */

const reads = vi.hoisted(() => ({ readQueryFanout: vi.fn() }));
vi.mock('@/lib/prompts-reads', () => reads);
const actions = vi.hoisted(() => ({
  trackFanoutQuery: vi.fn(),
  classifyFanoutIntents: vi.fn(async () => ({})),
}));
vi.mock('@/lib/actions/fanout', () => actions);
// Words AI adds to your prompts reads the site on its own; _fanout-words.test.tsx covers it.
vi.mock('./_fanout-words', () => ({ FanoutWords: () => null }));
// The plan's prompt locations left, read once for the tab (UX-01).
const quota = vi.hoisted(() => ({ getLocationQuota: vi.fn() }));
vi.mock('@/lib/actions/prompt', () => quota);
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Track is for admins and managers.
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));

const { QueryFanoutTab } = await import('./_fanout-tab');
const { toast } = await import('sonner');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const data: QueryFanoutData = {
  subQueries: [
    {
      query: 'best coffee beans',
      engines: ['chatgpt-web'],
      timesSearched: 3,
      sourcedPrompts: [{ id: 'p1', text: 'Best coffee subscription?' }],
      tracked: false,
      trackedPromptId: null,
    },
  ],
  totalObserved: 1,
  promptCoverage: [
    {
      id: 'p1',
      text: 'Best coffee subscription?',
      totalRuns: 3,
      runsWithFanout: 3,
      platforms: ['chatgpt-web'],
      fanoutPlatforms: ['chatgpt-web'],
    },
  ],
  engines: [],
  truncated: false,
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();
const onAddTopic = vi.fn();

async function render(isLocked: boolean) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <QueryFanoutTab
            brandId="b1"
            range={null}
            rangeLabel="last 7 days"
            onAddTopic={onAddTopic}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  // The High frequency view lists each sub-query with its Track button.
  const view = [...container.querySelectorAll('button')].find(
    (b) => b.textContent === 'High frequency',
  )!;
  await act(async () => view.click());
}

const track = () =>
  container.querySelector<HTMLButtonElement>(
    '[aria-label="Track “best coffee beans” as a prompt"]',
  )!;

beforeEach(() => {
  vi.clearAllMocks();
  reads.readQueryFanout.mockResolvedValue(data);
  actions.trackFanoutQuery.mockResolvedValue({ promptId: 'p2' });
  quota.getLocationQuota.mockResolvedValue({ maxPrompts: 50, used: 40 });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Track on the Query Fan-out tab', () => {
  it('opens the upgrade dialog, tracking nothing, on a read-only workspace', async () => {
    await render(true);
    await act(async () => track().click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Tracking prompts needs a plan');
    expect(actions.trackFanoutQuery).not.toHaveBeenCalled();
    expect(actions.classifyFanoutIntents).not.toHaveBeenCalled();
  });

  it('tracks the sub-query on an active plan', async () => {
    await render(false);
    await act(async () => track().click());
    expect(actions.trackFanoutQuery).toHaveBeenCalledWith(
      'b1',
      'best coffee beans',
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Added as a tracked prompt', {
      description: expect.stringMatching(/^Asked every day on .*ChatGPT/),
      action: { label: 'Change', onClick: expect.any(Function) },
    });
    expect(actions.classifyFanoutIntents).toHaveBeenCalledWith(['best coffee beans']);
  });

  it('asks for a topic first on a brand without one, and opens Add Topic in place', async () => {
    actions.trackFanoutQuery.mockResolvedValue({
      error: 'Add a topic first: prompts are grouped under topics.',
      code: 'no_topics',
    });
    await render(false);
    await act(async () => track().click());
    expect(document.body.textContent).toContain('Add a topic first');
    expect(toast.error).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    // The page's Topics tab, switched to in place: a button, not a link.
    const addTopic = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Add a topic',
    )!;
    await act(async () => addTopic.click());
    expect(onAddTopic).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Add a topic first');
  });
});

describe('Rows per page on the Query Fan-out tab', () => {
  const rows = () => container.querySelectorAll('[aria-label^="Track “search "]').length;
  const manySearches = (count: number): QueryFanoutData => ({
    ...data,
    subQueries: Array.from({ length: count }, (_, i) => ({
      ...data.subQueries[0],
      query: `search ${i}`,
    })),
    totalObserved: count,
  });

  afterEach(() => window.localStorage.clear());

  it('opens with ten, and offers more', async () => {
    reads.readQueryFanout.mockResolvedValue(manySearches(60));
    await render(false);
    expect(rows()).toBe(10);
    expect(container.querySelector('[aria-label="Rows per page"]')?.textContent).toContain('10');
  });

  it('keeps the choice made before', async () => {
    window.localStorage.setItem('ansvisor.fanouts.pageSize', '50');
    reads.readQueryFanout.mockResolvedValue(manySearches(60));
    await render(false);
    expect(rows()).toBe(50);
  });
});

describe('What a Track uses on the Query Fan-out tab (UX-01)', () => {
  const room = () => container.querySelector('[data-prompt-room]')?.textContent;

  it('says each one uses a prompt location and how many are left, read once for the tab', async () => {
    await render(false);
    expect(room()).toBe('Each one you track uses a prompt location · 10 left on your plan');
    expect(track().title).toBe('');
    expect(quota.getLocationQuota).toHaveBeenCalledTimes(1);
    expect(quota.getLocationQuota).toHaveBeenCalledWith('b1');
  });

  it('says before the click that a full plan saves it waiting, and still tracks it', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: 50, used: 50 });
    await render(false);
    expect(room()).toBe(
      "Your plan's prompt locations are all in use: what you track now is saved as waiting.",
    );
    expect(track().title).toBe(
      "Your plan's prompt locations are all in use, so this is saved as waiting.",
    );
    await act(async () => track().click());
    expect(actions.trackFanoutQuery).toHaveBeenCalledWith(
      'b1',
      'best coffee beans',
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
  });

  it('leaves the line out on an unlimited plan or an unread quota', async () => {
    quota.getLocationQuota.mockResolvedValue({ maxPrompts: -1, used: 900 });
    await render(false);
    expect(room()).toBeUndefined();

    act(() => root.unmount());
    root = createRoot(container);
    quota.getLocationQuota.mockRejectedValue(new Error('down'));
    await render(false);
    expect(room()).toBeUndefined();
  });
});

describe("the tab's header: one short line, the full text in an ⓘ", () => {
  const info = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="About Query Fan-out"]')!;
  const description = () =>
    document.getElementById(info().getAttribute('aria-describedby')!)!.textContent;
  const intro = () => container.querySelector('[data-fanout-intro]')!.textContent;
  const tip = () => document.querySelector('[data-slot="tooltip-content"]')?.textContent;
  const openTip = async () => {
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      info().focus();
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
  };
  const source =
    "Perplexity is no longer tracked and Bing AI Mode doesn't share its searches, so these come from ChatGPT only, which shares them on some days. There are fewer of them than before.";

  it('words each view in one short line, and keeps every sentence of the long text in the ⓘ', async () => {
    // render() ends on High frequency.
    await render(false);
    expect(intro()).toBe(
      'The sub-queries answer engines ran most often (last 7 days), observed, never predicted. Track any of them with +.',
    );
    const frequencyLong =
      'The sub-queries answer engines actually ran while building your answers (last 7 days) — observed, never predicted. Sorted by how often they were searched. Track any of them with the + to measure its own visibility.';
    expect(description()).toBe(`${frequencyLong} ${source}`);
    await openTip();
    expect(tip()).toBe(`${frequencyLong}${source}`);
    // The long text is no longer a paragraph on the page.
    const paragraphs = [...container.querySelectorAll('[data-slot="card-header"] p')];
    expect(paragraphs.map((p) => p.textContent).join(' ')).not.toContain('Sorted by how often');
    expect(paragraphs.map((p) => p.textContent).join(' ')).not.toContain('Perplexity');

    const byPrompt = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'By prompt',
    )!;
    await act(async () => byPrompt.click());
    // The expand column says what it holds, for screen readers (#3452).
    expect(emptyHeaders(container)).toEqual([]);
    expect(intro()).toBe(
      'Your tracked prompts, grouped by the sub-queries their answers actually triggered. Expand a prompt to see its fan-out.',
    );
    expect(description()).toBe(
      'Your tracked prompts grouped by the sub-queries their answers actually triggered — expand a prompt to see its observed fan-out. "Answers with fan-out" is how many of that prompt’s tracked answers ran a live search at all. ' +
        source,
    );
  });
});

describe('a narrow card (sidebar and Chat open)', () => {
  it('wraps the sub-query and prompt text by words, so the table fits the card (owner, 24 Dec 2026)', async () => {
    await render(false);
    // The text cells themselves, not the Sourced prompts chip that repeats a prompt.
    const cells = [...container.querySelectorAll('td')].filter(
      (td) =>
        td.firstChild?.nodeType === Node.TEXT_NODE &&
        ['best coffee beans', 'Best coffee subscription?'].includes(td.textContent ?? ''),
    );
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell.className).toContain('whitespace-normal');
      expect(cell.className).not.toContain('whitespace-nowrap');
      // A floor, so ordinary words never break letter by letter.
      expect(cell.className).toContain('min-w-36');
      expect(cell.className).not.toContain('break-all');
    }
  });
});

describe('intentKey', () => {
  it('keys a sub-query as the server caches its intent', async () => {
    const { intentKey } = await import('./_fanout-tab');
    expect(intentKey('  Best   CRM\ttools ')).toBe('best crm tools');
    expect(intentKey('x'.repeat(600))).toHaveLength(512);
  });
});

describe('Export CSV on the Query Fan-out tab', () => {
  it('writes one row per sub-query, with its platforms, prompts, intent and tracked state', async () => {
    const { fanoutExportRows, FANOUT_EXPORT_HEADERS } = await import('./_fanout-tab');
    const rows = fanoutExportRows(
      [
        {
          query: 'Best CRM tools',
          engines: ['chatgpt-web', 'perplexity'],
          timesSearched: 4,
          sourcedPrompts: [
            { id: 'p1', text: 'Best CRM?' },
            { id: 'p2', text: 'CRM for startups' },
          ],
          tracked: true,
          trackedPromptId: 'p9',
        },
        data.subQueries[0],
      ],
      { 'best crm tools': 'best-top' },
    );
    expect(rows).toHaveLength(2);
    expect(Object.keys(rows[0])).toEqual(FANOUT_EXPORT_HEADERS);
    expect(rows[0]).toMatchObject({
      sub_query: 'Best CRM tools',
      times_searched: 4,
      sourced_prompt_count: 2,
      sourced_prompts: 'Best CRM? | CRM for startups',
      intent: 'Best / Top',
      tracked: 'yes',
    });
    expect(String(rows[0].platforms).split('; ')).toHaveLength(2);
    // An intent still on its way is left blank.
    expect(rows[1]).toMatchObject({ intent: '', tracked: 'no', sourced_prompt_count: 1 });
  });

  it("puts the button in the header's slot, enabled once there are searches", async () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <QueryFanoutTab brandId="b1" range={null} rangeLabel="last 7 days" actionsSlot={slot} />
        </NextIntlClientProvider>,
      );
    });
    const button = slot.querySelector<HTMLButtonElement>('[data-action="export-csv"]');
    expect(button).not.toBeNull();
    expect(button!.disabled).toBe(false);
    act(() => root.unmount());
    root = createRoot(container);
    slot.remove();
  });
});

describe('A new range on the Query Fan-out tab', () => {
  const day = { from: '2026-12-26T00:00:00.000Z', days: 1 };
  const week = { from: '2026-12-20T00:00:00.000Z', days: 7 };
  const show = (range: typeof day, rangePreset: string, brandId = 'b1') =>
    act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <QueryFanoutTab
            brandId={brandId}
            range={range}
            rangePreset={rangePreset}
            rangeLabel="last days"
          />
        </NextIntlClientProvider>,
      );
    });
  const content = () => container.querySelector('[data-refreshing]');
  const loadingPlace = () => container.querySelector('[data-slot="fanout-words-loading"]');

  it('keeps the last rows in place until its own arrive, and shows a range read before at once', async () => {
    await show(day, '24h');
    expect(container.textContent).toContain('Best coffee subscription?');

    let arrive!: (value: QueryFanoutData) => void;
    reads.readQueryFanout.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
    await show(week, '7d');
    expect(content()).not.toBeNull();
    expect(loadingPlace()).toBeNull();
    expect(container.textContent).toContain('Best coffee subscription?');
    await act(async () =>
      arrive({
        ...data,
        promptCoverage: [{ ...data.promptCoverage[0], id: 'p9', text: 'Weekly prompt?' }],
        subQueries: [],
      }),
    );
    expect(content()).toBeNull();
    expect(container.textContent).toContain('Weekly prompt?');

    await show({ ...day }, '24h');
    expect(reads.readQueryFanout).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Best coffee subscription?');
  });

  it('drops an answer that comes after another range was picked', async () => {
    let late!: (value: QueryFanoutData) => void;
    reads.readQueryFanout.mockReturnValueOnce(new Promise((resolve) => (late = resolve)));
    await show(day, '24h');
    expect(loadingPlace()).not.toBeNull();
    await show(week, '7d');
    await act(async () =>
      late({
        ...data,
        subQueries: [],
        promptCoverage: [{ ...data.promptCoverage[0], text: 'Late' }],
      }),
    );
    expect(container.textContent).not.toContain('Late');
    expect(container.textContent).toContain('Best coffee subscription?');
  });

  it("never shows one brand's rows under another", async () => {
    await show(day, '24h');
    reads.readQueryFanout.mockReturnValueOnce(new Promise(() => {}));
    await show(day, '24h', 'b2');
    expect(loadingPlace()).not.toBeNull();
    expect(container.textContent).not.toContain('Best coffee subscription?');
  });
});
