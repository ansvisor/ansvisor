import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { BrandChangesResult } from '@/lib/actions/change-alerts';
import type { ChangeAlert } from '@/lib/change-alerts';
import type { PlatformTableRow } from '@/lib/insights-summary';
import { Highlights } from './_highlights';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/actions/user-brand-state', () => ({ hideCard: vi.fn(), showCard: vi.fn() }));
vi.mock('@/lib/visibility-reads', () => ({ readUserBrandState: async () => null }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
// Chat beside the page: null where the side panel isn't.
const chatPanel = vi.hoisted(() => ({
  value: null as null | { available: boolean; open: boolean; fill: Mock; toggle: Mock },
}));
vi.mock('@/components/chat/panel/chat-panel-context', () => ({
  useChatPanel: () => chatPanel.value,
}));

const NOW = '2026-12-24T09:00:00.000Z';

const change = (over: Partial<ChangeAlert> = {}): ChangeAlert => ({
  id: 'a1',
  day: '2026-12-24',
  platform: 'gemini-web',
  competitorId: null,
  competitorName: null,
  metric: 'visibility',
  window: '3d',
  current: 29.8,
  baseline: 41.2,
  change: -11.4,
  currentAnswers: 1240,
  ...over,
});

const rival = change({
  id: 'a2',
  platform: 'google-ai-mode',
  competitorId: 'c1',
  competitorName: 'Peec AI',
  window: '7d',
  current: 30.1,
  baseline: 18,
  change: 12.1,
  currentAnswers: 2870,
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  role.canManage = true;
  chatPanel.value = null;
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(read: BrandChangesResult, platforms?: PlatformTableRow[]) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Highlights
          brandId="b1"
          rivals={{ ok: false }}
          changes={read}
          platforms={platforms}
          rangeLabel="last 7 days"
        />
      </NextIntlClientProvider>,
    );
  });
}

const line = (id: string) => container.querySelector(`[data-change-alert="${id}"]`)!;

describe('ChangeAlerts', () => {
  it("states the brand's change with its numbers and links to the platform's answers", async () => {
    await render({ ok: true, now: NOW, alerts: [change()] });
    expect(line('a1').textContent).toContain(
      'Your brand on Gemini: Visibility 29.8/100, down from 41.2 · last 3 days vs the 28 days before · 1,240 answers',
    );
    const answers = line('a1').querySelector('[data-action="insights.changeAlerts.answers"]')!;
    expect(answers.textContent).toBe('See answers');
    expect(answers.getAttribute('href')).toBe('/dashboard/prompts?platform=gemini-web');
    expect(line('a1').querySelector('.bg-red-600')).not.toBeNull();
  });

  it("names a competitor's gain, with Compare to the head-to-head", async () => {
    await render({ ok: true, now: NOW, alerts: [rival] });
    expect(line('a2').textContent).toContain(
      'Peec AI on Google AI Mode: Visibility 30.1/100, up from 18',
    );
    expect(line('a2').textContent).toContain('last 7 days vs the 28 days before · 2,870 answers');
    const compare = line('a2').querySelector('[data-action="insights.changeAlerts.compare"]')!;
    // On the change's own 7 days, at the comparison.
    expect(compare.getAttribute('href')).toBe(
      '/dashboard/competitors?competitor=c1&preset=custom&from=2026-12-18&to=2026-12-24&view=comparison',
    );
    expect(line('a2').querySelector('.bg-amber-500')).not.toBeNull();
  });

  it('writes shares with % and a worse average position as worse', async () => {
    await render({
      ok: true,
      now: NOW,
      alerts: [
        change({
          id: 'n',
          metric: 'negative_sentiment',
          current: 14.7,
          baseline: 4.1,
          change: 10.6,
        }),
        change({ id: 'p', metric: 'average_position', current: 3.2, baseline: 2, change: 1.2 }),
      ],
    });
    expect(line('n').textContent).toContain('Gemini: Negative sentiment 14.7%, up from 4.1%');
    expect(line('p').textContent).toContain('Your average position got worse by 1.2 on Gemini');
  });

  it('hides a line for a week with ×, in this browser', async () => {
    await render({ ok: true, now: NOW, alerts: [change(), rival] });
    await act(async () =>
      line('a1').querySelector<HTMLButtonElement>('button[aria-label]')!.click(),
    );
    expect(container.querySelector('[data-change-alert="a1"]')).toBeNull();
    expect(
      JSON.parse(window.localStorage.getItem('ansvisor:change-alerts-dismissed:b1')!),
    ).toHaveProperty('a1');
  });

  it('shows the best rise, then the biggest fall, then the rest on Show more', async () => {
    const alerts = [
      ...[1, 2, 3, 4].map((i) => change({ id: `down${i}`, change: -10 - i })),
      change({ id: 'up1', change: 11 }),
      change({ id: 'up2', change: 14 }),
    ];
    await render({ ok: true, now: NOW, alerts });
    const ids = () =>
      [...container.querySelectorAll('[data-change-alert]')].map((el) =>
        el.getAttribute('data-change-alert'),
      );
    expect(ids()).toEqual(['up2', 'down4']);
    expect(container.querySelector('[data-slot="highlights-counts"]')!.textContent).toBe(
      '2 up · 4 down',
    );
    const more = container.querySelector<HTMLButtonElement>(
      '[data-action="insights.changeAlerts.more"]',
    )!;
    expect(more.textContent).toBe('Show 1 more up · 3 more down');
    await act(async () => more.click());
    // The rest as before: bad news first, then the biggest move.
    expect(ids()).toEqual(['up2', 'down4', 'down3', 'down2', 'down1', 'up1']);
    const fewer = container.querySelector<HTMLButtonElement>(
      '[data-action="insights.changeAlerts.fewer"]',
    )!;
    expect(fewer.textContent).toBe('Show fewer');
    await act(async () => fewer.click());
    expect(ids()).toEqual(['up2', 'down4']);
  });

  it('counts one way alone in Show more', async () => {
    const alerts = [1, 2, 3, 4].map((i) => change({ id: `x${i}`, change: 10 + i }));
    await render({ ok: true, now: NOW, alerts });
    expect(container.querySelector('[data-slot="highlights-counts"]')!.textContent).toBe(
      '4 up · 0 down',
    );
    expect(container.querySelector('[data-action="insights.changeAlerts.more"]')!.textContent).toBe(
      'Show 2 more up',
    );
  });

  it('with no rise, opens on the steadiest platform, then the biggest fall', async () => {
    const platform = (over: Partial<PlatformTableRow>): PlatformTableRow => ({
      name: 'ChatGPT',
      status: 'ok',
      runs: 400,
      visibility: 18,
      change: 0.4,
      coverage: null,
      shareOfVoice: null,
      avgPosition: null,
      worst: false,
      ...over,
    });
    const alerts = [1, 2, 3].map((i) => change({ id: `x${i}`, change: -10 - i }));
    await render({ ok: true, now: NOW, alerts }, [
      platform({ name: 'Gemini', visibility: 12, change: -22 }),
      platform({}),
      platform({ name: 'Perplexity', visibility: 30, change: 3 }),
      platform({ name: 'Copilot', status: 'lowSample', visibility: 50, change: 0 }),
    ]);
    const steady = container.querySelector('[data-change-alert-steady]')!;
    expect(steady.textContent).toContain(
      'Held at 18/100 on ChatGPT · the steadiest platform · last 7 days',
    );
    expect(
      [...container.querySelectorAll('[data-change-alert]')].map((el) =>
        el.getAttribute('data-change-alert'),
      ),
    ).toEqual(['x3']);
    expect(container.querySelector('[data-action="insights.changeAlerts.more"]')!.textContent).toBe(
      'Show 2 more down',
    );
  });

  it('names no steady platform when every platform moved, or a rise exists', async () => {
    const moved: PlatformTableRow = {
      name: 'ChatGPT',
      status: 'ok',
      runs: 400,
      visibility: 18,
      change: 9,
      coverage: null,
      shareOfVoice: null,
      avgPosition: null,
      worst: false,
    };
    await render({ ok: true, now: NOW, alerts: [change()] }, [moved]);
    expect(container.querySelector('[data-change-alert-steady]')).toBeNull();
    act(() => root.unmount());
    root = createRoot(container);
    await render({ ok: true, now: NOW, alerts: [change(), change({ id: 'u', change: 12 })] }, [
      { ...moved, change: 0 },
    ]);
    expect(container.querySelector('[data-change-alert-steady]')).toBeNull();
  });

  it('gives a fall "See why", which asks Chat about the answers and the rival', async () => {
    const fill = vi.fn();
    const toggle = vi.fn();
    chatPanel.value = { available: true, open: false, fill, toggle };
    await render({ ok: true, now: NOW, alerts: [change(), change({ id: 'u', change: 12 })] });
    expect(line('u').querySelector('[data-action="insights.changeAlerts.answers"]')).not.toBeNull();
    expect(line('u').querySelector('[data-action="insights.changeAlerts.why"]')).toBeNull();
    const why = line('a1').querySelector<HTMLButtonElement>(
      '[data-action="insights.changeAlerts.why"]',
    )!;
    expect(why.textContent).toBe('See why');
    await act(async () => why.click());
    expect(fill).toHaveBeenCalledWith(
      'Why did our Visibility change on Gemini: 29.8/100 in the last 3 days (Dec 22 – 24) vs 41.2 in the 28 days before? Show me the answers and the rival that took the spot.',
      {
        reference: {
          type: 'change',
          id: 'a1',
          label: 'Your brand on Gemini: Visibility 29.8/100, down from 41.2',
          scope: { days: 'Dec 22 – 24' },
        },
        chips: [
          {
            key: 'dates',
            label: 'Dec 22 – 24 vs the 28 days before',
            value: '2026-12-22/2026-12-24',
          },
          { key: 'filter:platform', label: 'Gemini', value: 'gemini-web' },
        ],
      },
    );
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it('asks about a competitor’s 7-day rise with the row’s own days, platform and values', async () => {
    const fill = vi.fn();
    chatPanel.value = { available: true, open: true, fill, toggle: vi.fn() };
    await render({ ok: true, now: NOW, alerts: [rival] });
    await act(async () =>
      line('a2')
        .querySelector<HTMLButtonElement>('[data-action="insights.changeAlerts.why"]')!
        .click(),
    );
    const [text, about] = fill.mock.calls[0];
    expect(text).toBe(
      "Why did Peec AI's Visibility rise on Google AI Mode: 30.1/100 in the last 7 days (Dec 18 – 24) vs 18 in the 28 days before? Show me the answers where they took our spot.",
    );
    expect(about.reference).toMatchObject({ type: 'change', id: 'a2' });
    expect(about.chips.map((chip: { value: string }) => chip.value)).toEqual([
      '2026-12-18/2026-12-24',
      'google-ai-mode',
    ]);
  });

  it('compares a competitor’s fall on its own 3 days', async () => {
    chatPanel.value = { available: true, open: true, fill: vi.fn(), toggle: vi.fn() };
    await render({
      ok: true,
      now: NOW,
      alerts: [change({ ...rival, window: '3d', current: 18, baseline: 30.1, change: -12.1 })],
    });
    expect(
      line('a2')
        .querySelector('[data-action="insights.changeAlerts.compare"]')!
        .getAttribute('href'),
    ).toContain('&from=2026-12-22&to=2026-12-24&view=comparison');
  });

  it('hides every change for a week with Hide all', async () => {
    const alerts = [1, 2, 3, 4, 5].map((i) => change({ id: `x${i}`, change: -10 - i }));
    await render({ ok: true, now: NOW, alerts });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="insights.changeAlerts.closeAll"]')!
        .click(),
    );
    expect(container.querySelector('[data-change-alerts]')).toBeNull();
    expect(
      Object.keys(JSON.parse(window.localStorage.getItem('ansvisor:change-alerts-dismissed:b1')!)),
    ).toHaveLength(5);
  });

  it('links Alert settings for Admins and Managers only', async () => {
    await render({ ok: true, now: NOW, alerts: [change()] });
    expect(
      container
        .querySelector('[data-action="insights.changeAlerts.settings"]')!
        .getAttribute('href'),
    ).toBe('/dashboard/settings/notifications#change-alerts');
    act(() => root.unmount());
    root = createRoot(container);
    role.canManage = false;
    await render({ ok: true, now: NOW, alerts: [change()] });
    expect(container.querySelector('[data-action="insights.changeAlerts.settings"]')).toBeNull();
  });

  it('shows nothing with no changes or on a failed read', async () => {
    await render({ ok: true, now: NOW, alerts: [] });
    expect(container.querySelector('[data-change-alerts]')).toBeNull();
    await render({ ok: false });
    expect(container.querySelector('[data-change-alerts]')).toBeNull();
  });
});
