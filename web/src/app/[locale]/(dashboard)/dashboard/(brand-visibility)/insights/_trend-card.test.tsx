import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { VisibilityRateTrendData } from '@/lib/actions/tracking';
import { TREND_VIEW_KEY } from '@/lib/insights-trend-daily';
import type { BrandGoal } from '@/lib/visibility-goal-read';
import type { BrandNote } from '@/lib/brand-notes';
import type { CompletedAction, TrendMarkerData } from '@/lib/insights-trend';

/**
 * The trend card's Rolling / Daily switch (#2371): Rolling by default, the
 * choice kept per browser, Daily with its caveat and low-sample legend, and
 * the headline the period's score either way.
 */

// The chart itself is recharts (measured in a real browser): a stub records what it is given.
const chart = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock('next/dynamic', () => ({
  default: () => (props: Record<string, unknown>) => {
    chart.props.push(props);
    return <div data-testid="chart" />;
  },
}));
const person = vi.hoisted(() => ({ canManage: false }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => person }));
const noteActions = vi.hoisted(() => ({ saveBrandNote: vi.fn(), deleteBrandNote: vi.fn() }));
vi.mock('@/lib/actions/brand-notes', () => noteActions);
const goalActions = vi.hoisted(() => ({
  saveVisibilityGoal: vi.fn(),
  removeVisibilityGoal: vi.fn(),
}));
vi.mock('@/lib/actions/visibility-goal', () => goalActions);
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({ guard: (fn: () => void) => fn }),
}));
vi.mock('@/lib/actions/brand', () => ({ setPinnedCompetitors: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => router,
}));

const { TrendCard } = await import('./_trend-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const data = (lowSample: boolean): VisibilityRateTrendData => ({
  entities: [{ key: 'you', name: 'Acme', isOwnBrand: true, domain: null, logoUrl: null }],
  points: [
    { date: 'Oct 13', day: '2026-10-13', answers: 300, values: { you: 21 } },
    { date: 'Oct 14', day: '2026-10-14', answers: 340, values: { you: 22.5 } },
  ],
  daily: [
    { date: 'Oct 13', day: '2026-10-13', answers: 40, lowSample: false, values: { you: 18 } },
    { date: 'Oct 14', day: '2026-10-14', answers: 12, lowSample, values: { you: 30 } },
  ],
  summary: { rate: 22.5, prevRate: null, change: null, prevFrom: '', prevTo: '' },
  pinned: [],
  windowDays: 30,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  person.canManage = false;
  chart.props = [];
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (
  lowSample = true,
  markers: TrendMarkerData | null = null,
  onNotesChange?: (notes: BrandNote[]) => void,
  goal: BrandGoal | null = null,
  onGoalChange?: () => void,
) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TrendCard
          brandId="b1"
          data={data(lowSample)}
          markers={markers}
          rangeLabel="last 30 days"
          answers={640}
          onPinnedChange={() => {}}
          onNotesChange={onNotesChange}
          goal={goal}
          onGoalChange={onGoalChange}
        />
      </NextIntlClientProvider>,
    ),
  );

const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name)!;
const lastChart = () => chart.props[chart.props.length - 1];
const caveat = () => container.querySelector('[data-slot="daily-caveat"]');

describe('TrendCard view switch', () => {
  it('opens on Rolling: the current chart, no daily caveat', () => {
    render();
    expect(button('Rolling').getAttribute('aria-pressed')).toBe('true');
    expect(button('Daily').getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(
      'Trend view',
    );
    expect(lastChart().view).toBe('rolling');
    expect(caveat()).toBeNull();
    expect(container.textContent).toContain('Visibility · last 30 days');
  });

  it('Daily draws the daily points with the caveat, and the headline stays the period score', () => {
    render();
    act(() => button('Daily').click());
    expect(button('Daily').getAttribute('aria-pressed')).toBe('true');
    expect(lastChart().view).toBe('daily');
    expect(lastChart().period).toBe(22.5);
    expect(caveat()?.textContent).toContain('Period score 22.5');
    expect(container.textContent).toContain('22.5');
    expect(container.textContent).toContain('Period score · last 30 days');
    expect(caveat()?.textContent).toContain('Low sample: fewer than 20 answers that day');
    expect(caveat()?.textContent).toContain(
      'can reflect a different mix of prompts or platforms, or runs that didn',
    );
  });

  it('leaves out the low-sample legend when no day is a low sample', () => {
    render(false);
    act(() => button('Daily').click());
    expect(caveat()?.textContent).not.toContain('Low sample');
  });

  it('remembers the choice in this browser', () => {
    render();
    act(() => button('Daily').click());
    expect(window.localStorage.getItem(TREND_VIEW_KEY)).toBe('daily');

    act(() => root.unmount());
    root = createRoot(container);
    render();
    expect(button('Daily').getAttribute('aria-pressed')).toBe('true');
    expect(lastChart().view).toBe('daily');

    act(() => button('Rolling').click());
    expect(window.localStorage.getItem(TREND_VIEW_KEY)).toBe('rolling');
  });
});

// Development plan 03: the days actions were completed, on the chart and under it.
describe('TrendCard completed-action markers', () => {
  const done = (id: string, actionNo: number, title: string): CompletedAction => ({
    id,
    actionNo,
    kind: 'content_draft',
    payload: { title },
    day: '2026-10-14',
  });
  type Placed = { kind: string; glyph: string; title: string; onOpen?: () => void };
  const chartMarkers = () => lastChart().markers as Placed[];
  const listed = () => container.querySelector('[data-slot="trend-marker-actions"]');

  beforeEach(() => router.push.mockReset());

  it('names a completed action, links it under the chart and opens it from its badge', () => {
    render(false, {
      promptsAdded: [],
      actionsCompleted: [done('a1', 7, 'Espresso guide')],
      goal: null,
    });
    const link = listed()!.querySelector('a')!;
    expect(link.textContent).toBe('Completed: Write: Espresso guide · Oct 14');
    expect(link.getAttribute('href')).toBe('/dashboard/action-center/actions/a1');
    const [badge] = chartMarkers();
    expect(badge).toMatchObject({ kind: 'actions', glyph: '✓' });
    badge.onOpen!();
    expect(router.push).toHaveBeenCalledWith('/dashboard/action-center/actions/a1');
  });

  it('counts a day of several and opens the completed actions', () => {
    render(false, {
      promptsAdded: [{ day: '2026-10-14', count: 2 }],
      actionsCompleted: [done('a1', 7, 'One'), done('a2', 8, 'Two')],
      goal: null,
    });
    const link = listed()!.querySelector('a')!;
    expect(link.textContent).toBe('2 actions completed · Oct 14');
    expect(link.getAttribute('href')).toBe('/dashboard/action-center/actions?status=completed');
    // The prompts' badge has nothing to open.
    expect(chartMarkers().map((m) => [m.kind, Boolean(m.onOpen)])).toEqual([
      ['prompts', false],
      ['actions', true],
    ]);
  });
});

describe('your own notes (#4234)', () => {
  const note = (id: string, day: string, title: string, body = ''): BrandNote => ({
    id,
    day,
    title,
    body,
  });
  const range = { from: '2026-10-01', to: '2026-10-14' };
  const withNotes = (notes: BrandNote[]): TrendMarkerData => ({
    promptsAdded: [],
    goal: null,
    notes,
    range,
  });
  const dialog = () => document.querySelector('[role="dialog"]');
  const labelled = (name: string) => document.querySelector(`[aria-label="${name}"]`);

  it('marks a day with two notes once, and opens both from the list', () => {
    render(
      true,
      withNotes([
        note('n1', '2026-10-13', 'New site', 'Moved to a new platform'),
        note('n2', '2026-10-13', 'Price change'),
      ]),
    );
    expect(lastChart().markers).toMatchObject([
      { kind: 'notes', date: 'Oct 13', title: '2 notes · Oct 13' },
    ]);
    act(() => button('2 notes · Oct 13').click());
    expect(dialog()?.textContent).toContain('New site');
    expect(dialog()?.textContent).toContain('Moved to a new platform');
    expect(dialog()?.textContent).toContain('Price change');
  });

  it('lets an analyst read, with nothing to add, edit or delete', () => {
    render(true, withNotes([note('n1', '2026-10-13', 'New site')]), vi.fn());
    expect(button('Add note')).toBeUndefined();
    act(() => button('New site · Oct 13').click());
    expect(dialog()?.textContent).toContain('New site');
    expect(labelled('Edit New site')).toBeNull();
    expect(labelled('Delete New site')).toBeNull();
  });

  it('is read only where the page keeps no notes, such as a dashboard', () => {
    person.canManage = true;
    render(true, withNotes([note('n1', '2026-10-13', 'New site')]));
    expect(button('Add note')).toBeUndefined();
  });

  it('can be added on the 24h view, which marks none', () => {
    person.canManage = true;
    render(true, null, vi.fn());
    act(() => button('Add note').click());
    expect(dialog()?.textContent).toContain('Title');
  });

  it('deletes on the second click only', async () => {
    person.canManage = true;
    noteActions.deleteBrandNote.mockResolvedValue(undefined);
    const changed = vi.fn();
    render(true, withNotes([note('n1', '2026-10-13', 'New site')]), changed);
    act(() => button('New site · Oct 13').click());
    const bin = () => labelled('Delete New site') as HTMLButtonElement;
    await act(async () => bin().click());
    expect(noteActions.deleteBrandNote).not.toHaveBeenCalled();
    await act(async () => bin().click());
    expect(noteActions.deleteBrandNote).toHaveBeenCalledWith({ brandId: 'b1', id: 'n1' });
    expect(changed).toHaveBeenCalledWith([]);
  });

  it('keeps a note saved on a day outside the range off the chart, and says so', async () => {
    person.canManage = true;
    const { toast } = await import('sonner');
    const before = note('n1', '2026-10-13', 'New site');
    noteActions.saveBrandNote.mockResolvedValue({ ...before, day: '2026-09-02' });
    const changed = vi.fn();
    render(true, withNotes([before]), changed);
    act(() => button('New site · Oct 13').click());
    act(() => (labelled('Edit New site') as HTMLButtonElement).click());
    await act(async () => {
      dialog()!
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(changed).toHaveBeenCalledWith([]);
    expect(toast.success).toHaveBeenCalledWith(
      'Note saved. Its day is outside the date range, so the chart doesn’t show it.',
    );
  });
});

describe('the goal with a date', () => {
  const goal: BrandGoal = {
    scoreTarget: 50,
    goal: {
      metric: 'ai_visibility',
      target: 50,
      startsOn: '2026-12-01',
      endsOn: '2027-03-31',
      status: 'behind',
      start: 38,
      now: 39.5,
      prompts: 42,
      daysLeft: 91,
      over: false,
    },
  };
  const row = () => container.querySelector('[data-slot="trend-goal"]');

  it('shows start, now, target, days left and the status, and no second goal line in the list', () => {
    render(true, { promptsAdded: [], goal: 50, actionsCompleted: [] }, undefined, goal);
    for (const part of ['Visibility score 50', '91 days left', '38', '39.5', 'Behind']) {
      expect(row()?.textContent).toContain(part);
    }
    expect(container.textContent).not.toContain(messages.insights.trend.goalLegend);
    // Read only without onGoalChange, or for an analyst.
    expect(row()?.querySelector(`[aria-label="${messages.insights.goal.edit}"]`)).toBeNull();
  });

  it('offers to date the KPI’s target, and saves it', async () => {
    person.canManage = true;
    goalActions.saveVisibilityGoal.mockResolvedValue(undefined);
    const changed = vi.fn();
    render(true, null, undefined, { goal: null, scoreTarget: 50 }, changed);
    expect(row()).toBeNull();
    act(() => button(messages.insights.goal.setDate).click());
    const form = document.querySelector('[role="dialog"] form')!;
    expect(form.querySelector<HTMLInputElement>('#trend-goal-target')?.value).toBe('50');
    await act(async () => form.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
    expect(goalActions.saveVisibilityGoal).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: 'b1',
        metric: 'ai_visibility',
        target: 50,
        restart: false,
      }),
    );
    expect(changed).toHaveBeenCalledOnce();
  });

  it('keeps the result once the day passed, and offers a new goal', () => {
    person.canManage = true;
    const over = { ...goal.goal!, over: true, status: 'ended' as const, daysLeft: 0 };
    render(true, null, undefined, { ...goal, goal: over }, vi.fn());
    expect(row()?.textContent).toContain(messages.insights.goal.status.ended);
    expect(button(messages.insights.goal.again)).toBeTruthy();
  });
});
