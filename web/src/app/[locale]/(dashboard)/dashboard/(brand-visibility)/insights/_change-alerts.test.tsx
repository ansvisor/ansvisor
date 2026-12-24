import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { getBrandChanges, type BrandChangesResult } from '@/lib/actions/change-alerts';
import type { ChangeAlert } from '@/lib/change-alerts';
import { ChangeAlerts } from './_change-alerts';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/actions/change-alerts', () => ({ getBrandChanges: vi.fn() }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));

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

async function render(read: BrandChangesResult) {
  vi.mocked(getBrandChanges).mockResolvedValue(read);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ChangeAlerts brandId="b1" />
      </NextIntlClientProvider>,
    );
  });
}

const line = (id: string) => container.querySelector(`[data-change-alert="${id}"]`)!;

describe('ChangeAlerts', () => {
  it("states the brand's change with its numbers and links to the platform's answers", async () => {
    await render({ ok: true, now: NOW, alerts: [change()] });
    expect(line('a1').textContent).toContain(
      'Visibility fell 11.4 pts on Gemini · 29.8 in the last 3 days vs 41.2 in the 28 days before · 1,240 answers',
    );
    const answers = line('a1').querySelector('[data-action="insights.changeAlerts.answers"]')!;
    expect(answers.textContent).toBe('See answers');
    expect(answers.getAttribute('href')).toBe('/dashboard/prompts?platform=gemini-web');
    expect(line('a1').querySelector('.bg-red-600')).not.toBeNull();
  });

  it("names a competitor's gain, with Compare to the head-to-head", async () => {
    await render({ ok: true, now: NOW, alerts: [rival] });
    expect(line('a2').textContent).toContain('Peec AI gained 12.1 pts on');
    expect(line('a2').textContent).toContain(
      'their Visibility 30.1 in the last 7 days vs 18 before · 2,870 answers',
    );
    const compare = line('a2').querySelector('[data-action="insights.changeAlerts.compare"]')!;
    expect(compare.getAttribute('href')).toBe('/dashboard/competitors?competitor=c1');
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
    expect(line('n').textContent).toContain('Negative sentiment rose 10.6 pts');
    expect(line('n').textContent).toContain('14.7% in the last 3 days vs 4.1%');
    expect(line('p').textContent).toContain('Average position got worse by 1.2 on Gemini');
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

  it('shows three, then the rest on Show more', async () => {
    const alerts = [1, 2, 3, 4, 5].map((i) => change({ id: `x${i}`, change: -10 - i }));
    await render({ ok: true, now: NOW, alerts });
    expect(container.querySelectorAll('[data-change-alert]')).toHaveLength(3);
    const more = container.querySelector<HTMLButtonElement>(
      '[data-action="insights.changeAlerts.more"]',
    )!;
    expect(more.textContent).toBe('Show 2 more');
    await act(async () => more.click());
    expect(container.querySelectorAll('[data-change-alert]')).toHaveLength(5);
    const fewer = container.querySelector<HTMLButtonElement>(
      '[data-action="insights.changeAlerts.fewer"]',
    )!;
    expect(fewer.textContent).toBe('Show fewer');
    await act(async () => fewer.click());
    expect(container.querySelectorAll('[data-change-alert]')).toHaveLength(3);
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
