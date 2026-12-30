import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { summarizePositions, type PositionAnswer } from '@/lib/prompt-positions';
import type { PromptPositionsData } from '@/lib/actions/prompt-positions';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

/**
 * The positions panel over a week: its cards carry the table's answer,
 * mention and citation counts beside the days, and a day block shows its
 * positions in a tooltip when hovered.
 */

const { getPromptPositions } = vi.hoisted(() => ({ getPromptPositions: vi.fn() }));
vi.mock('@/lib/actions/prompt-positions', () => ({ getPromptPositions }));
vi.mock('./prompt-improve-tab', () => ({
  ImproveTab: () => null,
  useImprove: () => ({ count: null, dirty: false }),
}));
vi.mock('@/components/filters/date-range-filter', () => ({
  DateRangeFilter: () => <div data-testid="range" />,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('@/lib/actions/content-drafts', () => ({ getDraftForPrompt: async () => null }));

// A trial without a card, and who looks: the locked rows say so.
const plan = vi.hoisted(() => ({ noCardTrial: false, canAdmin: true }));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ noCardTrial: plan.noCardTrial }),
}));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canAdmin: plan.canAdmin }) }));

const { PromptPositionsSheet } = await import('./prompt-positions-sheet');

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const WEEK = { from: '2026-10-04T00:00:00.000Z', to: '2026-10-10T23:59:59.999Z' };

const answer = (over: Partial<PositionAnswer> & { createdAt: string }): PositionAnswer => ({
  platform: 'chatgpt-web',
  region: 'US',
  mentioned: false,
  mentions: 0,
  mentionPosition: null,
  mentionTotal: null,
  sentiment: null,
  cited: false,
  citations: 0,
  citation: null,
  ...over,
});

function data({ locked = false, unanswered = false, slots = false } = {}): PromptPositionsData {
  const { summary, platforms } = summarizePositions(
    [
      answer({
        createdAt: '2026-10-08T02:00:00Z',
        mentioned: true,
        mentions: 3,
        mentionPosition: 2,
        mentionTotal: 3,
        cited: true,
        citations: 2,
        citation: { rank: 1, total: 4 },
      }),
      answer({ createdAt: '2026-10-09T02:00:00Z' }),
    ],
    [
      { id: 'chatgpt-web', label: 'ChatGPT', access: { state: 'included' } },
      ...(unanswered
        ? [
            {
              id: 'gemini-web' as const,
              label: 'Gemini',
              access: { state: 'included' as const },
            },
          ]
        : []),
      ...(locked
        ? [
            {
              id: 'google-aio' as const,
              label: 'Google AI Overviews',
              access: { state: 'locked' as const, requiredPlan: 'growth' as const },
            },
          ]
        : []),
      // Platforms sold as tracking slots: Grok's sentence is short, Claude's long.
      ...(slots
        ? (['grok-web', 'claude-web'] as const).map((id) => ({
            id,
            label: id === 'grok-web' ? 'Grok' : 'Claude',
            access: {
              state: 'locked' as const,
              requiredPlan: 'growth' as const,
              addSlots: true as const,
            },
          }))
        : []),
    ],
    WEEK,
  );
  return {
    prompt: { id: 'p1', text: 'Best coffee subscription?', topicName: null, isActive: true },
    planId: 'enterprise',
    window: WEEK,
    summary,
    platforms,
    improving: null,
    citedPage: null,
  };
}

/** Two answers that neither name nor cite the brand. */
function unnamed(): PromptPositionsData {
  const { summary, platforms } = summarizePositions(
    [answer({ createdAt: '2026-10-08T02:00:00Z' }), answer({ createdAt: '2026-10-09T02:00:00Z' })],
    [{ id: 'chatgpt-web', label: 'ChatGPT', access: { state: 'included' } }],
    WEEK,
  );
  return { ...data(), summary, platforms };
}

let container: HTMLDivElement;
let root: Root;
// The workspace's plan: active unless a test says it's read-only.
let isLocked = false;
const openUpgrade = vi.fn();

async function open(
  preset: '7d' | '24h' = '7d',
  more: Partial<React.ComponentProps<typeof PromptPositionsSheet>> = {},
  locale = 'en',
) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <PromptPositionsSheet
            prompt={{ id: 'p1', text: 'Best coffee subscription?' }}
            range={{ preset, from: '', to: '' }}
            window={WEEK}
            onRangeChange={() => {}}
            region=""
            onClose={() => {}}
            {...more}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    ),
  );
}

beforeEach(() => {
  isLocked = false;
  openUpgrade.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  getPromptPositions.mockResolvedValue(data());
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PromptPositionsSheet', () => {
  it('shows the work status in the header, to set there for an admin or manager', async () => {
    const onWorkStatusChange = vi.fn();
    await open('7d', { workStatus: 'todo', onWorkStatusChange });
    await act(async () => {});
    const chip = document.querySelector('[data-work-status] [aria-label="Set work status"]');
    expect(chip?.textContent).toBe('To do');
  });

  it('shows a set status only, and nothing without one, for anyone else', async () => {
    await open('7d', { workStatus: 'done' });
    await act(async () => {});
    expect(document.querySelector('[data-work-status]')?.textContent).toBe('Done');
    await open('7d', { workStatus: null });
    await act(async () => {});
    expect(document.querySelector('[data-work-status]')).toBeNull();
  });

  it('links to the AI answers behind the positions, on the prompt page', async () => {
    await open();
    const link = [...document.querySelectorAll('a')].find(
      (a) => a.textContent === 'See AI answers',
    );
    expect(link?.getAttribute('href')).toBe('/dashboard/prompts/p1#ai-answers');
    // Beside the period, not squeezed between the badges and the dates.
    expect(link?.parentElement?.querySelector('[data-testid="range"]')).not.toBeNull();
  });

  it('offers content first in the Improve tab when no answer names the brand', async () => {
    getPromptPositions.mockResolvedValue(unnamed());
    const onStartContent = vi.fn();
    await open('7d', { initialTab: 'improve', brandId: 'b1', onStartContent });
    await act(async () => {});
    expect(document.body.textContent).toContain('No answer mentions or cites you here');
    const create = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Create content',
    )!;
    await act(async () => create.click());
    expect(onStartContent).toHaveBeenCalledWith({
      kind: 'prompt',
      id: 'p1',
      text: 'Best coffee subscription?',
      method: 'create',
    });
  });

  it('opens the upgrade dialog from Create content on a read-only workspace', async () => {
    isLocked = true;
    getPromptPositions.mockResolvedValue(unnamed());
    const onStartContent = vi.fn();
    await open('7d', { initialTab: 'improve', brandId: 'b1', onStartContent });
    await act(async () => {});
    const create = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Create content',
    )!;
    await act(async () => create.click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Creating content needs a plan');
    expect(onStartContent).not.toHaveBeenCalled();
  });

  it('offers no content step where the page gives no way to start', async () => {
    getPromptPositions.mockResolvedValue(unnamed());
    await open('7d', { initialTab: 'improve' });
    expect(document.body.textContent).not.toContain('Create content');
  });

  it("puts the table's answer, mention and citation counts beside the days", async () => {
    await open();
    const text = document.body.textContent ?? '';
    expect(text).toContain('2 answers');
    expect(text).toContain('In 1 of 2 answers · 3 mentions');
    expect(text).toContain('In 1 of 2 answers · 2 citations');
    expect(text).not.toContain('your plan includes');
  });

  it("says the 24h cards' answer counts cover the period, not the latest run", async () => {
    await open('24h');
    const text = document.body.textContent ?? '';
    expect(text).toContain('2 answers in this period');
    expect(text).toContain('In 1 of 2 answers in this period · 3 mentions');
  });

  it("lists each platform's latest answer in 24h, mention first, then citation", async () => {
    getPromptPositions.mockResolvedValue(data({ unanswered: true }));
    await open('24h');
    const rows = [...document.querySelectorAll<HTMLElement>('[data-platform]')];
    expect(rows.map((r) => r.dataset.platform)).toEqual(['chatgpt-web', 'gemini-web']);

    // The latest answer (Oct 9) named and cited nothing; the one before did.
    const blocks = [...rows[0].querySelectorAll('dl > div')].map((b) => b.textContent);
    expect(blocks).toEqual([
      'MentionNot mentionedDetected earlier in this period',
      'CitationNot citedDetected earlier in this period',
    ]);
    expect(rows[1].textContent).toContain('No completed tracking runs in this period');
  });

  describe('in a trial without a card', () => {
    afterEach(() => {
      plan.noCardTrial = false;
      plan.canAdmin = true;
    });

    it("says Growth's platforms open with the plan, and starts it from the trial band", async () => {
      plan.noCardTrial = true;
      getPromptPositions.mockResolvedValue(data({ locked: true }));
      const started = vi.fn();
      window.addEventListener('aeo:no-card-start-plan', started);
      await open();
      const row = document.querySelector<HTMLElement>('[data-locked]')!;
      expect(row.textContent).toContain('Opens when your plan starts · Start your plan to track');
      expect(row.textContent).not.toContain('Upgrade');
      const button = row.querySelector('button')!;
      expect(button.textContent).toBe('Start your plan');
      await act(async () => button.click());
      expect(started).toHaveBeenCalledOnce();
      window.removeEventListener('aeo:no-card-start-plan', started);
    });

    it('asks a member to turn to an admin, with no button', async () => {
      plan.noCardTrial = true;
      plan.canAdmin = false;
      getPromptPositions.mockResolvedValue(data({ locked: true }));
      await open();
      const row = document.querySelector<HTMLElement>('[data-locked]')!;
      expect(row.textContent).toContain('Ask an admin to start the plan');
      expect(row.querySelector('button, a')).toBeNull();
    });
  });

  it('says the counts leave out a platform the plan locks', async () => {
    getPromptPositions.mockResolvedValue(data({ locked: true }));
    await open();
    expect(document.body.textContent).toContain(
      'Answer counts cover the platforms your plan includes.',
    );
  });

  it.each(['7d', '24h'] as const)(
    'puts Add slots on its own row under the sentence, however short (%s)',
    async (preset) => {
      getPromptPositions.mockResolvedValue(data({ slots: true }));
      await open(preset);
      for (const id of ['grok-web', 'claude-web']) {
        const row = document.querySelector<HTMLElement>(`[data-locked="${id}"]`)!;
        // A column: the sentence first, the button under it at the start.
        expect(row.className).toContain('flex-col');
        expect(row.className).toContain('items-start');
        expect(row.className).not.toContain('justify-between');
        const [sentence, button] = [...row.children];
        expect(sentence.textContent).toContain('Not in your plan yet');
        expect(button.textContent).toBe('Add slots');
        expect(button.getAttribute('href')).toBe('/dashboard/settings/billing#plan-add-ons');
      }
    },
  );

  it("shows a day's positions in a tooltip when its block is hovered", async () => {
    await open();
    const block = document.querySelector<HTMLElement>('[data-day="2026-10-08"]')!;
    // The browser's own tooltip is gone: it lagged and couldn't be styled.
    expect(block.hasAttribute('title')).toBe(false);

    await act(async () => {
      block.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      block.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    });
    const tooltip = document.querySelector('[data-slot="tooltip-content"]');
    expect(tooltip?.textContent).toContain('Oct 8, 2026 · 1 run');
    expect(tooltip?.textContent).toContain('Mentioned · Mid · #2 of 3');
    expect(tooltip?.textContent).toContain('Cited · Early · #1 of 4');
  });

  it("dates a day's tooltip in the interface language", async () => {
    await open('7d', {}, 'tr');
    const block = document.querySelector<HTMLElement>('[data-day="2026-10-08"]')!;
    await act(async () => {
      block.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      block.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
    });
    const tooltip = document.querySelector('[data-slot="tooltip-content"]');
    expect(tooltip?.textContent).toContain('8 Eki 2026 · 1 run');
  });

  it('writes the dates under a week of blocks for a wide panel, and keeps them from the screen reader', async () => {
    await open();
    const row = document.querySelector<HTMLElement>('[data-slot="heatmap-days"]')!;
    // Shown only once the sheet is wide (a container query); Compact keeps the small blocks.
    expect(row.className).toContain('hidden');
    expect(row.className).toContain('@4xl:flex');
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.textContent).toContain('Oct 8');
    const block = document.querySelector<HTMLElement>('[data-day="2026-10-08"]')!;
    expect(block.className).toContain('@4xl:flex-1');
  });

  it('adds the size buttons next to the close button', async () => {
    await open();
    const sizes = document.querySelectorAll('[data-action="sheet.size"]');
    expect([...sizes].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Compact',
      'Wide',
      'Full screen',
    ]);
  });

  it('leaves sentiment out when staff turned the brand’s off (00622)', async () => {
    const opened = async () => {
      await open();
      const toggle = document.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
      await act(async () => toggle.click());
      return document.body.textContent ?? '';
    };
    expect(await opened()).toContain('sentiment in mentioning answers');

    act(() => root.unmount());
    root = createRoot(container);
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Acme', sentimentEnabled: false } as Brand],
      activeBrandId: 'b1',
    });
    try {
      const text = await opened();
      expect(text).not.toContain('sentiment in mentioning answers');
      expect(text).not.toContain(messages.prompts.positionsSheet.sentimentUnavailable);
    } finally {
      useBrandStore.setState({ brands: [], activeBrandId: null });
    }
  });

  it("puts a day's date, mention, citation and runs on one row when a platform opens", async () => {
    await open();
    const toggle = document.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
    await act(async () => toggle.click());
    const row = document.querySelector<HTMLElement>('[data-slot="day-row"]')!;
    // Three columns, centred on one line: the date, the answers, the run count.
    expect(row.className).toContain('sm:grid-cols-[7rem_1fr_auto]');
    expect(row.className).toContain('sm:items-center');
    expect(row.children).toHaveLength(3);
    expect(row.children[0].textContent).toMatch(/2026/);
    expect(row.children[2].textContent).toMatch(/run/);
  });

  describe("quotes from each engine's latest answer", () => {
    /** ChatGPT's latest answer quoted, Gemini with no answer to quote. */
    function quoted(): PromptPositionsData {
      const d = data({ unanswered: true });
      return {
        ...d,
        platforms: d.platforms.map((p) =>
          p.id === 'chatgpt-web'
            ? {
                ...p,
                latest: p.latest ? { ...p.latest, id: 'r-latest' } : p.latest,
                latestQuote: [
                  { text: '…try ' },
                  { text: 'Acme Coffee', kind: 'brand' as const },
                  { text: ' or ' },
                  { text: 'Bean Co', kind: 'competitor' as const },
                  { text: ' for beans…' },
                ],
              }
            : p,
        ),
      };
    }

    for (const preset of ['24h', '7d'] as const) {
      it(`quotes the answer on its card, names marked, with a link to it (${preset})`, async () => {
        getPromptPositions.mockResolvedValue(quoted());
        await open(preset);
        const quotes = [...document.querySelectorAll<HTMLElement>('[data-slot="answer-quote"]')];
        expect(quotes).toHaveLength(1);
        const [quote] = quotes;
        expect(quote.closest('[data-platform], .px-3')?.textContent).toContain('ChatGPT');
        expect(quote.querySelector('blockquote')?.textContent).toBe(
          '…try Acme Coffee or Bean Co for beans…',
        );
        const marks = [...quote.querySelectorAll<HTMLElement>('mark')].map((m) => [
          m.dataset.kind,
          m.textContent,
        ]);
        expect(marks).toEqual([
          ['brand', 'Acme Coffee'],
          ['competitor', 'Bean Co'],
        ]);
        expect(quote.querySelector('mark[data-kind="brand"]')?.className).toContain(
          'bg-emerald-500/15',
        );
        expect(quote.querySelector('mark[data-kind="competitor"]')?.className).toContain(
          'bg-red-500/10',
        );
        expect(quote.querySelector('figcaption')?.textContent).toBe(
          'Quote from the answerSee the full answer',
        );
        // The link opens this very answer on the prompt page.
        const link = quote.querySelector('a')!;
        expect(link.getAttribute('href')).toBe('/dashboard/prompts/p1?answer=r-latest#ai-answers');
        expect(document.querySelector('[data-slot="quote-key"]')?.textContent).toBe(
          'Your brandCompetitors',
        );
      });
    }

    it('shows no quote and no key when no answer has text to quote', async () => {
      await open('24h');
      expect(document.querySelector('[data-slot="answer-quote"]')).toBeNull();
      expect(document.querySelector('[data-slot="quote-key"]')).toBeNull();
    });
  });
});
