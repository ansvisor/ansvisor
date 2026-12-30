// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';
import type { ContentOpportunity } from '@/types';
import { SteadinessCard, SteadinessLine, UnsteadyFilterChip } from './opportunity-unsteady';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAGE = 'https://owner.com/espresso';
const FIGURES = {
  prompts: 3,
  week: 0.25,
  month: 0.52,
  days: [null, ...Array(22).fill(0.6), ...Array(7).fill(0.25)] as (number | null)[],
};
const opportunity = (over: Partial<ContentOpportunity> = {}) =>
  ({
    id: 'o1',
    status: 'new',
    decision: 'optimize',
    sourceData: { targetPages: [{ url: PAGE }] },
    unsteady: FIGURES,
    ...over,
  }) as ContentOpportunity;

let container: HTMLDivElement;
let root: Root;
const render = (node: ReactNode) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    ),
  );
const slot = (name: string) => container.querySelector<HTMLElement>(`[data-slot="${name}"]`);

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => act(async () => root.unmount()));

describe('SteadinessLine', () => {
  it('labels it, with a bar a day and both shares', async () => {
    await render(<SteadinessLine opportunity={opportunity()} />);
    expect(slot('unsteady-badge')?.textContent).toBe('Sometimes named');
    expect(container.textContent).toContain('Last 7 days 25% · 30 days 52%');
    expect(slot('unsteady-days')?.getAttribute('aria-label')).toContain('52%');
    expect(slot('unsteady-days')?.querySelectorAll('[style]')).toHaveLength(30);
  });

  it('calls it a quick win only with a page and 40% or more', async () => {
    await render(<SteadinessLine opportunity={opportunity()} />);
    expect(slot('quick-win-badge')).not.toBeNull();
    await render(
      <SteadinessLine opportunity={opportunity({ unsteady: { ...FIGURES, month: 0.39 } })} />,
    );
    expect(slot('quick-win-badge')).toBeNull();
    await render(<SteadinessLine opportunity={opportunity({ decision: 'create' })} />);
    expect(slot('quick-win-badge')).toBeNull();
  });

  it('says started work is steady now, and nothing for the rest', async () => {
    await render(
      <SteadinessLine opportunity={opportunity({ unsteady: undefined, steady: true })} />,
    );
    expect(container.textContent).toBe('Named steadily lately');
    await render(<SteadinessLine opportunity={opportunity({ unsteady: undefined })} />);
    expect(container.textContent).toBe('');
  });
});

describe('SteadinessCard', () => {
  it('names the page to strengthen, or that there is none', async () => {
    await render(<SteadinessCard opportunity={opportunity()} />);
    expect(slot('steadiness-card')?.textContent).toContain(PAGE);
    await render(<SteadinessCard opportunity={opportunity({ decision: 'create' })} />);
    expect(slot('steadiness-card')?.textContent).toContain('without a page of yours');
    expect(slot('steadiness-card')?.textContent).not.toContain(PAGE);
  });

  it('says why one closed by itself', async () => {
    await render(
      <SteadinessCard
        opportunity={opportunity({
          unsteady: undefined,
          status: 'archived',
          sourceData: { settled: { at: '2026-12-30T00:00:00Z' } },
        })}
      />,
    );
    expect(container.textContent).toContain('Closed by itself');
  });
});

describe('UnsteadyFilterChip', () => {
  it('shows with a count, toggles, and stays while picked', async () => {
    const onPick = vi.fn();
    await render(<UnsteadyFilterChip count={0} picked={false} onPick={onPick} />);
    expect(container.querySelector('button')).toBeNull();
    await render(<UnsteadyFilterChip count={2} picked={false} onPick={onPick} />);
    expect(container.textContent).toBe('Sometimes named · 2');
    await act(async () => container.querySelector('button')!.click());
    expect(onPick).toHaveBeenCalledWith(true);
    await render(<UnsteadyFilterChip count={0} picked onPick={onPick} />);
    expect(container.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
  });
});
