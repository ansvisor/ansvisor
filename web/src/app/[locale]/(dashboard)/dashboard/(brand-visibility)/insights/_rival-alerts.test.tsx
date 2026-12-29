import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { RivalSignalsResult } from '@/lib/actions/rival-alerts';
import type { RivalSignal } from '@/lib/rival-alerts';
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
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));

const day = (d: number) => new Date(Date.UTC(2026, 11, d, 3, 30)).toISOString();
const RUNS = [13, 14, 15, 16, 17, 18, 19, 20].map(day);
const NOW = '2026-12-20T09:00:00.000Z';

const pass = (over: Partial<RivalSignal> = {}): RivalSignal => ({
  id: 's1',
  kind: 'competitor_crossed',
  competitorId: 'c1',
  competitorName: 'Acme',
  competitorRate: 58,
  brandRate: 56,
  detectedAt: day(15),
  lastDetectedAt: day(20),
  actionId: 'a1',
  ...over,
});

const overtake: RivalSignal = {
  id: 'o1',
  kind: 'competitor_overtaken',
  competitorId: 'c9',
  competitorName: 'Bravo',
  competitorRate: 51,
  brandRate: 56,
  detectedAt: day(18),
  lastDetectedAt: day(18),
  actionId: null,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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

async function render(read: RivalSignalsResult) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Highlights brandId="b1" rivals={read} changes={{ ok: false }} />
      </NextIntlClientProvider>,
    );
  });
}

describe('RivalAlerts', () => {
  it('names the competitor that passed you, with Recover to its action', async () => {
    await render({ ok: true, now: NOW, runs: RUNS, signals: [pass()] });
    const line = container.querySelector('[data-rival-alert="passed"]')!;
    expect(line.textContent).toContain(
      'Acme passed you · their 7-day visibility 58% vs your 56% · seen in 6 of 7 runs',
    );
    const recover = container.querySelector('[data-action="insights.rivalAlerts.recover"]')!;
    expect(recover.textContent).toBe('Recover');
    expect(recover.getAttribute('href')).toBe('/dashboard/action-center/actions?action=a1');
  });

  it('wraps the whole line on a narrow page instead of cutting it (owner, 24 Dec 2026)', async () => {
    await render({ ok: true, now: NOW, runs: RUNS, signals: [pass()] });
    const text = container.querySelector('[data-slot="rival-alert-text"]')!;
    expect(text.className).toContain('break-words');
    expect(text.className).not.toContain('truncate');
  });

  it('offers Why? until the pass has an action, and +N more for the others', async () => {
    await render({
      ok: true,
      now: NOW,
      runs: RUNS,
      signals: [
        pass({ actionId: null }),
        pass({ id: 's2', competitorId: 'c2', competitorName: 'Cedar', competitorRate: 57 }),
      ],
    });
    expect(container.querySelector('[data-action="insights.rivalAlerts.recover"]')).toBeNull();
    expect(
      container.querySelector('[data-action="insights.rivalAlerts.why"]')!.getAttribute('href'),
    ).toBe('/dashboard/action-center/signals?signal=s1');
    const more = container.querySelector('[data-action="insights.rivalAlerts.more"]')!;
    expect(more.textContent).toBe('+1 more');
    expect(more.getAttribute('href')).toBe('/dashboard/action-center/signals?category=competitor');
  });

  it('says whom you overtook, with See for the head-to-head and no button', async () => {
    await render({ ok: true, now: NOW, runs: RUNS, signals: [overtake] });
    expect(container.querySelector('[data-rival-alert="overtook"]')!.textContent).toContain(
      'You overtook Bravo · your 7-day visibility 56% vs their 51%',
    );
    expect(
      container.querySelector('[data-action="insights.rivalAlerts.see"]')!.getAttribute('href'),
    ).toBe('/dashboard/competitors?competitor=c9');
    expect(container.querySelector('[data-rival-alert="passed"]')).toBeNull();
  });

  it('closes a line for a week in this browser', async () => {
    await render({ ok: true, now: NOW, runs: RUNS, signals: [pass()] });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Close the alert about Acme for a week"]',
        )!
        .click(),
    );
    expect(container.querySelector('[data-rival-alerts]')).toBeNull();
    expect(
      Object.keys(JSON.parse(localStorage.getItem('ansvisor:rival-alerts-dismissed:b1')!)),
    ).toEqual(['s1']);
  });

  it('shows nothing on a failed read', async () => {
    await render({ ok: false });
    expect(container.querySelector('[data-rival-alerts]')).toBeNull();
  });

  it('shows nothing for a pass seen on one day only', async () => {
    await render({ ok: true, now: NOW, runs: RUNS, signals: [pass({ detectedAt: day(20) })] });
    expect(container.querySelector('[data-rival-alerts]')).toBeNull();
  });
});
