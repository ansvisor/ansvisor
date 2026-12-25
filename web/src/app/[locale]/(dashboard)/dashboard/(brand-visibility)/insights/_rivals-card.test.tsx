import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonData, CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { RivalsCard } from './_rivals-card';

const reads = vi.hoisted(() => ({ getChosenFirst: vi.fn(() => new Promise(() => {})) }));
vi.mock('@/lib/visibility-reads', () => reads);

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = (over: Partial<CompetitorComparisonEntry>): CompetitorComparisonEntry =>
  ({
    visibilityRate: 0,
    totalMentions: 0,
    positionFactor: null,
    isOwnBrand: false,
    ...over,
  }) as CompetitorComparisonEntry;

const data: CompetitorComparisonData = {
  brands: [
    brand({
      name: 'Hoka',
      isOwnBrand: true,
      visibilityRate: 64,
      totalMentions: 20,
      positionFactor: 0.5,
    }),
    brand({
      name: 'Nike',
      competitorId: 'n',
      visibilityRate: 68,
      totalMentions: 60,
      positionFactor: 0.8,
    }),
  ],
  providerRows: [
    { provider: 'Perplexity', Hoka: 50, Nike: 70 },
    { provider: 'ChatGPT', Hoka: 60, Nike: 72 },
    { provider: 'Gemini', Hoka: 66, Nike: 61 },
  ],
};

let container: HTMLDivElement;
let root: Root;

function render() {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <RivalsCard
          data={data}
          entities={[
            { key: 'you', name: 'Hoka', isOwnBrand: true, domain: 'hoka.com', logoUrl: null },
            { key: 'n', name: 'Nike', isOwnBrand: false, domain: 'nike.com', logoUrl: null },
          ]}
          brandId="b1"
          filters={{ datePreset: '7d', dateFrom: '', dateTo: '', region: '', topic: '', model: '' }}
        />
      </NextIntlClientProvider>,
    );
  });
}

const tab = (metric: string) =>
  container.querySelector<HTMLButtonElement>(`[role="tab"][data-metric="${metric}"]`)!;
const rows = () =>
  [...container.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent),
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

// A cell's text starts with the logo's initials (its fallback while the image loads).
describe('RivalsCard', () => {
  it('opens on Visibility, platforms from ChatGPT and Gemini, your row marked', () => {
    render();
    expect(tab('visibility').getAttribute('aria-selected')).toBe('true');
    const heads = [...container.querySelectorAll('th[data-platform]')].map((th) =>
      th.getAttribute('data-platform'),
    );
    expect(heads).toEqual(['ChatGPT', 'Gemini', 'Perplexity']);
    expect(rows()).toEqual([
      ['NNike', '68%', '72%', '61%', '70%'],
      ['HHokaYou', '64%', '60%', '66%', '50%'],
    ]);
    expect(container.querySelector('tr[data-own]')?.textContent).toContain('Hoka');
  });

  it('switches metric: share of voice overall only', () => {
    render();
    act(() => tab('shareOfVoice').click());
    expect(container.querySelectorAll('th[data-platform]')).toHaveLength(0);
    expect(rows()).toEqual([
      ['NNike', '75%'],
      ['HHokaYou', '25%'],
    ]);
  });

  it('has no Sentiment tab: rivals have no tone to show', () => {
    render();
    expect([...container.querySelectorAll('[role="tab"]')].map((b) => b.textContent)).toEqual([
      'Visibility',
      'Share of voice',
      'Position',
      'Chosen first',
    ]);
  });

  it('reads Chosen first only once its tab opens', () => {
    render();
    expect(reads.getChosenFirst).not.toHaveBeenCalled();
    act(() => tab('chosenFirst').click());
    expect(reads.getChosenFirst).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[aria-label="Loading Chosen first"]')).not.toBeNull();
    act(() => tab('visibility').click());
    expect(rows()).toHaveLength(2);
  });

  it('shows position as a place, best first, with the gap to the leader', () => {
    render();
    act(() => tab('position').click());
    expect(rows()).toEqual([
      ['NNike', '#1.3', 'Leader'],
      ['HHokaYou', '#2.0', '0.8 places behind'],
    ]);
    expect(container.textContent).toContain('#1 is named first, so lower is better');
  });
});
