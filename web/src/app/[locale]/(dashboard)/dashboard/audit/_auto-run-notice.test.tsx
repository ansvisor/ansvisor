import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { AuditAutoStatus, AutoAuditRun } from '@/lib/actions/audits';
import { AutoRunNotice, daysUntil } from './_auto-run-notice';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const BRAND = 'brand-1';
const NOW = new Date(2026, 9, 27, 15, 0);

const run = (over: Partial<AutoAuditRun> = {}): AutoAuditRun => ({
  id: 'run-1',
  day: 7,
  status: 'completed',
  startedAt: '2026-10-07T12:00:00.000Z',
  finishedAt: '2026-10-07T12:20:00.000Z',
  pages: 3,
  completed: 2,
  running: 0,
  criticalIssues: 3,
  ...over,
});

const runs = (done: (day: number) => boolean) =>
  [1, 7, 14, 21, 28].map((day) => ({
    day,
    at: `2026-10-${String(day).padStart(2, '0')}T00:00:00.000Z`,
    done: done(day),
  }));

const auto = (over: Partial<AuditAutoStatus> = {}): AuditAutoStatus => ({
  enabled: true,
  setting: null,
  emailAfterRun: false,
  perRun: 25,
  reserved: 25,
  used: 100,
  running: 0,
  periodStart: '2026-10-01T00:00:00.000Z',
  periodEnd: '2026-11-01T00:00:00.000Z',
  // Four runs done, day 28's still to come.
  runs: runs((day) => day < 28),
  nextRun: { day: 28, at: '2026-10-28T00:00:00.000Z' },
  ...over,
});

let container: HTMLDivElement;
let root: Root;

type Props = Partial<ComponentProps<typeof AutoRunNotice>>;
function render(props: Props = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AutoRunNotice brandId={BRAND} run={null} auto={auto()} now={NOW} {...props} />
      </NextIntlClientProvider>,
    );
  });
}

/** The strip's line, without its buttons. */
const line = () => container.querySelector('p')?.textContent ?? '';
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name);

// An in-memory localStorage: the test environment has none.
const store = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
  },
});

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('daysUntil', () => {
  it('counts calendar days, whatever the hour', () => {
    expect(daysUntil(new Date(2026, 9, 27, 23, 0).toISOString(), NOW)).toBe(0);
    expect(daysUntil(new Date(2026, 9, 28, 0, 30).toISOString(), NOW)).toBe(1);
    expect(daysUntil(new Date(2026, 10, 3).toISOString(), NOW)).toBe(7);
  });
});

describe('AutoRunNotice, the Overview’s status strip', () => {
  it('reads as the mockup: the last run, its pages and critical issues, and the next run', () => {
    render({ run: run({ pages: 2 }) });
    expect(line()).toBe(
      'Last auto-audit Oct 7 · 2 pages · 3 critical issues · next run Oct 28 (25 pages)',
    );
    // The run's day bold, its critical issues bold and red in both themes.
    expect(container.querySelector('p b')?.textContent).toBe('Oct 7');
    const critical = [...container.querySelectorAll('p b')].find((b) =>
      b.textContent?.includes('critical'),
    )!;
    expect(critical.className).toContain('text-red-600');
    expect(critical.className).toContain('dark:text-red-400');
  });

  it('sits on the dark goal card, with no shining button', () => {
    render({ run: run({ pages: 2 }) });
    const strip = container.querySelector('[data-testid="audit-status-strip"]')!;
    expect(strip.hasAttribute('data-goal-card')).toBe(true);
    expect(strip.querySelectorAll('.glow-shine')).toHaveLength(0);
  });

  it('keeps no critical issues plain', () => {
    render({ run: run({ pages: 2, criticalIssues: 0 }) });
    expect(line()).toContain('0 critical issues');
    expect(container.querySelector('.text-red-600')).toBeNull();
  });

  it("counts the audits that failed, so they don't go missing", () => {
    render({ run: run() });
    expect(line()).toBe(
      "Last auto-audit Oct 7 · 2 pages · 3 critical issues · 1 page couldn't be audited · next run Oct 28 (25 pages)",
    );
  });

  it("says within a day when the next run's turn has started without it", () => {
    // Day 21's turn lasts until day 28, and it hasn't run (turned on after the sweep).
    render({ run: run({ pages: 2 }), auto: auto({ runs: runs((day) => day < 21) }) });
    expect(line()).toContain('next run within a day');
  });

  it('shows a run still going, and no next run while auto-audit is off', () => {
    render({
      run: run({ status: 'running', pages: 3, completed: 1, running: 2, criticalIssues: 0 }),
      auto: auto({ enabled: false }),
    });
    expect(line()).toBe('Last auto-audit Oct 7 · Auditing 3 pages · 1 done');
  });

  it('leads to the pages the run audited, and to the Issues tab', () => {
    const onViewPages = vi.fn();
    const onViewIssues = vi.fn();
    render({ run: run(), onViewPages, onViewIssues });
    act(() => button('View pages')!.click());
    expect(onViewPages).toHaveBeenCalledOnce();
    const viewIssues = button('View issues →')!;
    expect(viewIssues.dataset.action).toBe('audit.viewIssues');
    act(() => viewIssues.click());
    expect(onViewIssues).toHaveBeenCalledOnce();
  });

  it('has no View issues while the Issues tab has nothing to show', () => {
    render({ run: run(), onViewPages: vi.fn() });
    expect(button('View issues →')).toBeUndefined();
  });

  it('stays dismissed for that run, then says when the next one runs; a new run shows', () => {
    render({ run: run() });
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]')!.click());
    expect(line()).toBe('Next auto-audit tomorrow · 25 pages');
    expect(window.localStorage.getItem(`audit-auto-run-dismissed:${BRAND}`)).toBe('run-1');

    render({ run: run() });
    expect(line()).toBe('Next auto-audit tomorrow · 25 pages');
    render({ run: run({ id: 'run-2', startedAt: '2026-10-14T12:00:00.000Z' }) });
    expect(line()).toContain('Last auto-audit Oct 14');
  });

  it("says when the next run is without a run, next month's first once this month's are over, and when it's off", () => {
    render();
    expect(line()).toBe('Next auto-audit tomorrow · 25 pages');
    expect(container.querySelector('p b')?.textContent).toBe('tomorrow');
    render({ auto: auto({ runs: runs(() => true), nextRun: null }) });
    expect(line()).toBe('Next auto-audit on Nov 1 · 25 pages');
    render({ auto: auto({ enabled: false }) });
    expect(line()).toBe('Auto-audit off');
  });

  it('says a run that read no page couldn’t audit any, with the guide, never 0 pages', () => {
    render({
      run: run({ pages: 5, completed: 0, criticalIssues: 0 }),
      dot: { colour: 'red', reason: 'auditUnreachable' },
    });
    expect(line()).toContain(
      'None of the 5 pages could be audited: your site didn’t answer or turned our reader away',
    );
    expect(line()).not.toContain('0 pages');
    expect(line()).not.toContain('critical');
    expect(line()).not.toContain('couldn’t reach your site');
    expect(
      container.querySelector<HTMLAnchorElement>('[data-action="audit.letAnsvisorIn"]')?.href,
    ).toBe('https://docs.ansvisor.com/guides/ansvisor-bot#when-site-audit-is-blocked');

    // Some pages audited: the count of the rest, and no guide.
    render({ run: run({ pages: 5, completed: 2 }) });
    expect(line()).toContain("3 pages couldn't be audited");
    expect(container.querySelector('[data-action="audit.letAnsvisorIn"]')).toBeNull();
  });

  it('shows nothing with nothing to say', () => {
    render({ auto: null });
    expect(container.textContent).toBe('');
  });

  it('holds its place while the page loads, so nothing under it moves', () => {
    render({ loading: true });
    const placeholder = container.querySelector('[data-testid="audit-status-strip-skeleton"]')!;
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    expect(placeholder.hasAttribute('data-goal-card')).toBe(true);
    expect(placeholder.className).toContain('px-4 py-2.5');
    expect(line()).toBe('');
  });

  it('says what the new run found beside its green dot', () => {
    render({
      run: run(),
      dot: { colour: 'green', reason: 'auditFinished', values: { scores: '72 → 78', fixed: 3 } },
    });
    const dot = container.querySelector('[data-menu-dot="green"]')!;
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe('New results: Score 72 → 78 · 3 issues fixed');
    expect(container.textContent).toContain('Score 72 → 78 · 3 issues fixed');
  });

  it('names the new critical checks, and keeps red and yellow with no run, with Set up', () => {
    const onSetUp = vi.fn();
    render({
      auto: auto({ enabled: false, setting: false }),
      dot: { colour: 'yellow', reason: 'autoAuditOff' },
      onSetUp,
    });
    expect(container.querySelector('[data-menu-dot="yellow"]')?.getAttribute('title')).toBe(
      'Needs you: auto-audit is off',
    );
    expect(line()).toContain('Auto-audit');
    act(() => button('Set up')!.click());
    expect(onSetUp).toHaveBeenCalled();

    render({
      auto: null,
      dot: {
        colour: 'red',
        reason: 'newCritical',
        values: { count: 2, issues: 'ai-bot-access,json-ld-validity' },
      },
    });
    expect(container.querySelector('[data-menu-dot="red"]')?.getAttribute('aria-label')).toBe(
      'Needs attention: 2 new critical issues: AI crawlers blocked, structured data broken',
    );
  });
});
