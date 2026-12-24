import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { TrackingHealth, TrackingRun } from '@/lib/tracking-health';

/**
 * Staff's Tracking health page (00632): the red line while the scraping
 * provider refuses tasks for credits, problem runs first with the rest
 * folded, and the settings saved then the page read again.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const actions = vi.hoisted(() => ({ saveTrackingSettings: vi.fn() }));
vi.mock('@/lib/actions/staff-tracking-health', () => actions);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const { TrackingHealthView } = await import('./_tracking-health');

const NOW = '2026-12-15T04:30:00.000Z';

const run = (extra: Partial<TrackingRun>): TrackingRun => ({
  brandId: 'b',
  brandName: 'Brand',
  zone: 'UTC',
  dueAt: '2026-12-15T02:00:00.000Z',
  startedAt: '2026-12-15T02:00:10.000Z',
  finishedAt: '2026-12-15T02:41:00.000Z',
  status: 'done',
  late: false,
  failedReason: null,
  planned: 10,
  answered: 10,
  waiting: 0,
  waitingOverAnHour: 0,
  missing: 0,
  refused: 0,
  problem: false,
  ...extra,
});

const health = (extra: Partial<TrackingHealth> = {}): TrackingHealth => ({
  generatedAt: NOW,
  settings: { balance_after_top_up: null, topped_up_at: null, warn_days: 3, disk_limit_gb: 200 },
  provider: {
    today: {
      credits: 100,
      refusedCredits: 12,
      refusedRateLimit: 1,
      refusedServer: 0,
      refusedOther: 0,
      firstCreditRefusalAt: '2026-12-15T03:12:00.000Z',
    },
    lastCreditRefusalAt: '2026-12-15T04:12:00.000Z',
    lastBalance: { balance: 2, at: '2026-12-15T04:12:00.000Z' },
    averageCredits: 90,
    creditsLeft: null,
    daysLeft: null,
  },
  runs: {
    rows: [
      run({ brandId: 'p', brandName: 'Test Problem', status: 'failed', problem: true }),
      run({ brandId: 'ok', brandName: 'Test Fine' }),
    ],
    summary: {
      counts: { due: 2, done: 1, running: 0, notStarted: 0, failed: 1, late: 0 },
      tasks: { planned: 20, answered: 10, waiting: 0, waitingOverAnHour: 0, missing: 0 },
      zones: [
        {
          zone: 'UTC',
          brands: 2,
          dueAt: '2026-12-15T02:00:00.000Z',
          lastFinishedAt: '2026-12-15T02:41:00.000Z',
          finished: true,
          tasks: 20,
          late: false,
        },
      ],
    },
  },
  database: { error: 'down' },
  sends: { credits: '2026-12-15T04:12:00.000Z' },
  ...extra,
});

let container: HTMLDivElement;
let root: Root;

const render = (h: TrackingHealth | null) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TrackingHealthView health={h} />
      </NextIntlClientProvider>,
    ),
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  actions.saveTrackingSettings.mockReset().mockResolvedValue({ ok: true });
  router.refresh.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('TrackingHealthView', () => {
  it('says so when the API did not answer', () => {
    render(null);
    expect(container.textContent).toContain("The API server didn't answer");
  });

  it('shows the red line while the provider refuses tasks for credits', () => {
    render(health());
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('refusing tasks for credits');
    expect(alert?.textContent).toContain('The balance it reported: 2.');
  });

  it('says how many missing answers the same-day catch-up brought in (00692)', () => {
    const h = health();
    const runs = h.runs as Extract<TrackingHealth['runs'], { summary: unknown }>;
    runs.summary.tasks = { ...runs.summary.tasks, missing: 46, caughtUp: 140 };
    render(h);
    expect(container.textContent).toContain('140 more caught up the same day');
  });

  it('has no red line an hour after the last refusal', () => {
    render(health({ generatedAt: '2026-12-15T05:30:00.000Z' }));
    expect(container.textContent).not.toContain('refusing tasks for credits');
  });

  it('lists problem runs and folds the rest until asked', () => {
    render(health());
    expect(container.textContent).toContain('Test Problem');
    expect(container.textContent).not.toContain('Test Fine');
    const showAll = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show all 2'),
    )!;
    act(() => showAll.click());
    expect(container.textContent).toContain('Test Fine');
  });

  it('keeps the page when one part could not be read', () => {
    render(health());
    expect(container.textContent).toContain("Couldn't read the database's size.");
    expect(container.textContent).toContain('Alerts to staff');
  });

  it('shows the alert recipients saved, or that the server’s list is used (00636)', () => {
    render(health());
    expect(container.querySelector<HTMLInputElement>('#tracking-recipients')!.value).toBe('');
    expect(container.textContent).toContain('Empty: the API server’s list is used.');
  });

  it('fills the field with the recipients saved (00636)', () => {
    const saved = health();
    saved.settings = { ...saved.settings, alert_recipients: ['ops@x.test', 'cto@x.test'] };
    render(saved);
    expect(container.querySelector<HTMLInputElement>('#tracking-recipients')!.value).toBe(
      'ops@x.test, cto@x.test',
    );
    expect(container.textContent).toContain('2 addresses saved');
  });

  it('saves the balance after a top-up, then reads the page again', async () => {
    render(health());
    const balance = container.querySelector<HTMLInputElement>('#tracking-balance')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(balance, '2,000,000');
      balance.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(actions.saveTrackingSettings).toHaveBeenCalledWith({
      balance: 2_000_000,
      warnDays: 3,
      diskLimitGb: 200,
      recipients: '',
    });
    expect(router.refresh).toHaveBeenCalled();
  });
});
