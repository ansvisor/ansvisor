import { act, type ReactElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../messages/en.json';
import type { AiUsage } from '@/lib/billing/ai-usage';
import type { RunAsk } from './run-now-dialog';

/**
 * Run now's question (UX-03): on how many brands, what pays, and an
 * estimate of the AI usage it may spend — its runs' 30-day average times
 * one run a brand, against what is left of the monthly limit — or "no
 * estimate yet" without such runs. How the estimate is made is behind an (i).
 */

// The tip shown inline, so its words can be read without hovering.
vi.mock('@/components/ui/tooltip', async () => {
  const { cloneElement } = await import('react');
  return {
    Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
    TooltipTrigger: ({ render, children }: { render: ReactElement; children: ReactNode }) =>
      cloneElement(render, {}, children),
    TooltipContent: ({ children }: { children: ReactNode }) => (
      <span data-slot="tooltip">{children}</span>
    ),
  };
});
// The header meter's read of this period's AI usage.
const meter = vi.hoisted(() => ({ usage: null as AiUsage | null | undefined }));
vi.mock('@/components/providers/ai-usage-provider', () => ({
  useAiUsage: () => ({ usage: meter.usage, refresh: () => {} }),
}));

const { RunNowDialog } = await import('./run-now-dialog');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const used = (percentUsed: number): AiUsage => ({
  plan: 'growth',
  planName: 'Growth',
  periodStart: null,
  periodEnd: null,
  unlimited: false,
  percentUsed,
  features: [],
});

const base: RunAsk = {
  id: 'a1',
  name: 'Citation win-back',
  runBrands: 3,
  keyProvider: null,
  maxRunShare: 0.1,
  // 4 runs used 6% of the limit in 30 days: 1.5% each.
  usage30d: { share: 0.06, ownKeyShare: 0, runs: 4 },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  meter.usage = used(38);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const dialog = () => document.body.querySelector<HTMLElement>('[data-slot="agent-run-dialog"]');
const slot = (name: string) =>
  document.body.querySelector<HTMLElement>(`[data-slot="agent-run-${name}"]`);

function render(ask: RunAsk) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RunNowDialog ask={ask} onConfirm={() => {}} onCancel={() => {}} />
      </NextIntlClientProvider>,
    ),
  );
}

describe('RunNowDialog', () => {
  it("estimates its runs' average times one run a brand, and what is left of the limit", () => {
    render(base);
    expect(dialog()?.textContent).toContain('Runs on 3 brands, one run each');
    expect(slot('estimate')?.textContent).toContain(
      'Estimate: about 4.5% of your monthly AI limit',
    );
    // How it's made, behind the (i).
    const tip = slot('estimate')?.querySelector('[data-slot="tooltip"]')?.textContent;
    expect(tip).toContain('Its runs used about 1.5% each over the last 30 days.');
    expect(tip).toContain('Run now queues 3 runs, one a brand.');
    expect(tip).toContain('A run can use more or less than the average.');
    expect(slot('left')?.textContent).toBe('62% of your monthly AI limit is left.');
    expect(slot('left')?.className).not.toContain('amber');
  });

  it('says so, in amber, when less is left than the estimate', () => {
    meter.usage = used(97);
    render(base);
    expect(slot('left')?.textContent).toBe(
      'Only 3% of your monthly AI limit is left, less than the estimate.',
    );
    expect(slot('left')?.className).toContain('text-amber-700');
  });

  it('has no estimate yet without a run in the last 30 days', () => {
    render({ ...base, usage30d: { share: 0, ownKeyShare: 0, runs: 0 } });
    expect(slot('estimate')?.textContent).toBe(
      'No estimate yet: it has no runs in the last 30 days to go by.',
    );
    expect(dialog()?.textContent).not.toContain('Estimate: about');
    expect(slot('left')?.textContent).toBe('62% of your monthly AI limit is left.');
  });

  it('keeps the line, unseen, while the meter is read, so nothing moves when it comes', () => {
    meter.usage = undefined;
    render(base);
    expect(slot('left')?.className).toContain('invisible');
    expect(slot('left')?.getAttribute('aria-hidden')).toBe('true');
  });

  it("estimates nothing when its own key pays or the plan isn't metered", () => {
    render({ ...base, keyProvider: 'anthropic' });
    expect(slot('estimate')).toBeNull();
    expect(slot('left')).toBeNull();

    meter.usage = null;
    render({ ...base, usage30d: null });
    expect(slot('estimate')).toBeNull();
    expect(slot('left')).toBeNull();
    expect(dialog()?.textContent).not.toContain('%');
  });

  it('shows the estimate without what is left when nothing is metered here', () => {
    meter.usage = null;
    render(base);
    expect(slot('estimate')).not.toBeNull();
    expect(slot('left')).toBeNull();
  });
});
