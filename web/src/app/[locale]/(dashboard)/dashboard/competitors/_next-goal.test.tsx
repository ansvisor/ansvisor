import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../../messages/en.json';
import ar from '../../../../../../messages/ar.json';
import type { BoardRow, NextGoal, Rung } from '@/lib/competitors/next-goal';

/** Your next goal and the Road to #1 on Competitors (the owner's mockup, 1 Dec 2026). */

const { chatPanel } = vi.hoisted(() => ({
  chatPanel: vi.fn(
    (): {
      available: boolean;
      open: boolean;
      fill: (text: string) => void;
      toggle: () => void;
    } | null => null,
  ),
}));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPanel: chatPanel,
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { NextGoalCard, RoadToTop } = await import('./_next-goal');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  chatPanel.mockReset().mockReturnValue(null);
});

const row = (id: string | null, name: string, rank: number, score: number): BoardRow => ({
  id,
  name,
  rank,
  score,
  scoreChange: null,
});
const you = row(null, 'Acme', 6, 28.2);
const peec = row('c5', 'Peec AI', 5, 31.6);
const pass: NextGoal = { kind: 'pass', you, rival: peec, gap: 3.4, progress: 89 };
const platform = { platform: 'ChatGPT', you: 24, them: 38 };
const topics = [
  { topic: 'AI rank tracking', you: 10, them: 40, diff: -30 },
  { topic: 'AI citations', you: 20, them: 30, diff: -10 },
];

function renderGoal(
  goal: NextGoal,
  props: Partial<Parameters<typeof NextGoalCard>[0]> = {},
  { locale = 'en', dir = 'ltr' }: { locale?: string; dir?: string } = {},
) {
  const onCompare = vi.fn();
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="UTC">
        <div dir={dir}>
          <NextGoalCard
            goal={goal}
            period="last 30 days"
            platform={platform}
            topics={topics}
            onCompare={onCompare}
            {...props}
          />
        </div>
      </NextIntlClientProvider>,
    ),
  );
  return onCompare;
}

const goalCard = () => container.querySelector<HTMLElement>('[data-slot="next-goal"]')!;
const button = (action: string) =>
  container.querySelector<HTMLButtonElement>(`[data-action="competitors.${action}"]`);

describe('Your next goal', () => {
  it('names the rival to pass, the points between you, and how far along you are', () => {
    renderGoal(pass);
    const text = goalCard().textContent;
    // The period it's set over, as Visibility's band names it.
    expect(text).toContain('Your next goal · last 30 days');
    expect(container.querySelector('h2')!.textContent).toBe('Pass Peec AI for #5');
    expect(text).toContain('Peec AI scores 31.6/100, you 28.2. Close 3.4 to pass them.');
    expect(text).toContain('#6 You · 28.2');
    expect(text).toContain('89% of the way');
    expect(text).toContain('#5 Peec AI · 31.6');
    const bar = container.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute('aria-valuenow')).toBe('89');
    expect(bar.getAttribute('aria-label')).toBe("Your score is 89% of Peec AI's");
    expect(container.querySelector<HTMLElement>('[data-slot="goal-progress"]')!.style.width).toBe(
      '89%',
    );
  });

  it('is the shared dark goal card, with one shining button', () => {
    chatPanel.mockReturnValue({ available: true, open: false, fill: vi.fn(), toggle: vi.fn() });
    renderGoal(pass);
    expect(goalCard().hasAttribute('data-goal-card')).toBe(true);
    expect(goalCard().querySelectorAll('.glow-shine')).toHaveLength(1);
    expect(goalCard().querySelector('[data-action="competitors.goalPlan"]')!.className).toContain(
      'glow-shine',
    );
  });

  it('shows the fastest way up: the platform and the topics where you trail them', () => {
    renderGoal(pass);
    expect(container.querySelector('[data-slot="goal-platform"]')!.textContent).toBe(
      'ChatGPT · names you in 24% of prompts, Peec AI in 38%',
    );
    const chips = [...container.querySelectorAll('[data-slot="goal-topics"] li')];
    expect(chips.map((chip) => chip.textContent)).toEqual(['AI rank tracking', 'AI citations']);
    expect(chips[0].getAttribute('title')).toBe('AI rank tracking: you 10, Peec AI 40');
  });

  it('shows a skeleton in that half only while the topics load, and leaves out none it has', () => {
    renderGoal(pass, { topics: 'loading' });
    expect(container.querySelector('[data-slot="goal-topics-loading"]')).not.toBeNull();
    // The rest of the card is there already.
    expect(container.querySelector('h2')!.textContent).toBe('Pass Peec AI for #5');
    expect(container.querySelector('[data-slot="goal-platform"]')).not.toBeNull();
    expect(button('goalCompare')).not.toBeNull();

    renderGoal(pass, { topics: [], platform: null });
    expect(container.querySelector('[data-slot="goal-levers"]')).toBeNull();
  });

  it('fills Chat’s box with a plan request naming the rival, the gap, the platform and topics, and opens it', () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.mockReturnValue({ available: true, open: false, fill, toggle });
    renderGoal(pass);
    const plan = button('goalPlan')!;
    expect(plan.textContent).toBe('Build my plan to pass them');
    act(() => plan.click());
    const text = fill.mock.lastCall![0] as string;
    expect(text).toContain(
      "On Competitors Peec AI is #5 with a Visibility score of 31.6/100; we're on 28.2, 3.4 behind.",
    );
    expect(text).toContain('On ChatGPT, answers name Peec AI in 38% of our prompts and us in 24%.');
    expect(text).toContain(
      'They score higher than us on the topics AI rank tracking and AI citations.',
    );
    expect(text).toContain('Build me a plan to pass them');
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('leaves an open panel open, and has no plan button where the panel isn’t', () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.mockReturnValue({ available: true, open: true, fill, toggle });
    renderGoal(pass);
    act(() => button('goalPlan')!.click());
    expect(fill).toHaveBeenCalledTimes(1);
    expect(toggle).not.toHaveBeenCalled();

    chatPanel.mockReturnValue(null);
    renderGoal(pass);
    expect(button('goalPlan')).toBeNull();
    expect(button('goalCompare')).not.toBeNull();
  });

  it('compares head-to-head with the rival', () => {
    const onCompare = renderGoal(pass);
    expect(button('goalCompare')!.textContent).toBe('Compare head-to-head');
    act(() => button('goalCompare')!.click());
    expect(onCompare).toHaveBeenCalledExactlyOnceWith('c5');
  });

  it('at #1 says to stay there and show up in more prompts, and how far behind the nearest follower is', () => {
    const onCompare = renderGoal({
      kind: 'top',
      you: row(null, 'Acme', 1, 50),
      follower: row('c1', 'Profound', 2, 44.1),
      gap: 5.9,
    });
    expect(container.querySelector('h2')!.textContent).toBe('Stay #1 and show up in more prompts');
    expect(goalCard().textContent).toContain('Your nearest follower, Profound, is 5.9 behind');
    const discover = container.querySelector<HTMLAnchorElement>(
      '[data-action="competitors.goalDiscoverPrompts"]',
    )!;
    expect(discover.textContent).toBe('Discover new prompts');
    expect(discover.getAttribute('href')).toBe('/dashboard/prompts/suggestions');
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(button('goalPlan')).toBeNull();
    act(() => button('goalCompare')!.click());
    expect(onCompare).toHaveBeenCalledWith('c1');
  });

  it('on the same score says you are level, with no bar', () => {
    renderGoal({
      kind: 'level',
      you: row(null, 'Acme', 4, 31.7),
      rival: row('a', 'Ahrefs', 5, 31.7),
    });
    expect(container.querySelector('h2')!.textContent).toBe('Level with Ahrefs at #4');
    expect(goalCard().textContent).toContain(
      "You're both on 31.7 — pull ahead to hold #4 on your own",
    );
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('says plainly why there is no goal on a low sample', () => {
    renderGoal({ kind: 'lowSample' });
    expect(goalCard().textContent).toContain(
      "You're named in fewer than 10 prompts in this period, so you're not ranked yet.",
    );
    expect(container.querySelector('h2')).toBeNull();
    expect(button('goalCompare')).toBeNull();
  });
});

function renderRoad(
  rungs: Rung[],
  near: number,
  passed: BoardRow[] = [],
  { locale = 'en', dir = 'ltr' }: { locale?: string; dir?: string } = {},
) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={locale === 'ar' ? ar : en} timeZone="UTC">
        <div dir={dir}>
          <RoadToTop you={you} rungs={rungs} near={near} passed={passed} periodKind="month" />
        </div>
      </NextIntlClientProvider>,
    ),
  );
}

const rungs: Rung[] = [
  { row: peec, gap: 3.4, near: true },
  { row: row('a', 'Ahrefs', 4, 31.7), gap: 3.5, near: true },
  { row: row('o', 'Otterly', 3, 32.2), gap: 4, near: true },
  { row: row('s', 'Semrush', 2, 40.2), gap: 12, near: false },
  { row: row('p', 'Profound', 1, 44.1), gap: 15.9, near: false },
];

describe('the Road to #1', () => {
  it('lists you, then each brand above with the points it is ahead, the near ones highlighted', () => {
    renderRoad(rungs, 3);
    expect(container.querySelector('[data-slot="road-you"]')!.textContent).toBe('#6 You 28.2');
    const items = [...container.querySelectorAll<HTMLElement>('[data-slot="road-rung"]')];
    expect(items.map((item) => [item.textContent, item.dataset.near])).toEqual([
      ['#5 Peec AI +3.4', 'true'],
      ['#4 Ahrefs +3.5', 'true'],
      ['#3 Otterly +4.0', 'true'],
      ['#2 Semrush +12.0', 'false'],
      ['#1 Profound +15.9', 'false'],
    ]);
    // Far ones muted and dashed; near ones solid.
    expect(items[3].querySelector('span.border-dashed')).not.toBeNull();
    expect(items[0].querySelector('span.border-dashed')).toBeNull();
    expect(items[0].getAttribute('aria-label')).toBe('#5 Peec AI, scores 3.4 more than you');
    // One line that scrolls sideways on a narrow screen.
    const list = container.querySelector('ol')!;
    expect(list.className).toContain('overflow-x-auto');
    expect(list.className).toContain('whitespace-nowrap');
  });

  it('says how many rivals are within reach once there are two or more', () => {
    renderRoad(rungs, 3);
    expect(container.querySelector('[data-slot="road-headline"]')!.textContent).toBe(
      '3 rivals score within 4 of you: 3 places within reach',
    );
    renderRoad(rungs.slice(0, 1), 1);
    expect(container.querySelector('[data-slot="road-headline"]')).toBeNull();
  });

  it('celebrates the rivals you passed, only when there are some', () => {
    renderRoad(rungs, 3, [row('x', 'Searchable', 7, 25), row('y', 'Surfer', 8, 24)]);
    expect(container.querySelector('[data-slot="road-passed"]')!.textContent).toBe(
      'This monthYou passed Searchable and Surfer.',
    );
    renderRoad(rungs, 3, [
      row('w', 'A', 7, 25),
      row('x', 'B', 8, 24),
      row('y', 'C', 9, 23),
      row('z', 'D', 10, 22),
    ]);
    expect(container.querySelector('[data-slot="road-passed"]')!.textContent).toContain(
      'You passed A, B, C and 1 more.',
    );
    renderRoad(rungs, 3, []);
    expect(container.querySelector('[data-slot="road-passed"]')).toBeNull();
  });
});

describe('right to left (Arabic)', () => {
  // A physical left/right class, as src/lib/rtl-physical-classes.test.ts counts them.
  const PHYSICAL =
    /(?<![\w-])-?(?:m[lr]-|p[lr]-|(?:left|right)-|text-(?:left|right)(?![\w-])|border-[lr](?![a-z])|rounded-(?:l|r|tl|tr|bl|br)(?![a-z])|translate-x-|space-x-)/;
  const classes = () =>
    [...container.querySelectorAll('[class]')].map((el) => el.getAttribute('class') ?? '');

  it('reads in Arabic with logical classes only, its arrows turned', () => {
    chatPanel.mockReturnValue({ available: true, open: false, fill: vi.fn(), toggle: vi.fn() });
    renderGoal(pass, {}, { locale: 'ar', dir: 'rtl' });
    expect(container.querySelector('h2')!.textContent).toBe('تجاوز Peec AI واحصل على المرتبة #5');
    expect(classes().filter((c) => PHYSICAL.test(c))).toEqual([]);
    expect(container.querySelector('[data-slot="goal-levers"]')!.className).toContain(
      'lg:border-s',
    );
    expect(button('goalPlan')!.querySelector('svg')!.getAttribute('class')).toContain(
      'rtl:-scale-x-100',
    );

    renderRoad(rungs, 3, [], { locale: 'ar', dir: 'rtl' });
    expect(container.querySelector('[data-slot="road-headline"]')!.textContent).toContain(
      '3 منافسين',
    );
    expect(classes().filter((c) => PHYSICAL.test(c))).toEqual([]);
    for (const chevron of container.querySelectorAll('[data-slot="road-rung"] svg')) {
      expect(chevron.getAttribute('class')).toContain('rtl:-scale-x-100');
    }
  });
});
