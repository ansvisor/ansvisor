import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonData, CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';
import { RivalsCard } from './_rivals-card';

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
    brand({ name: 'Hoka', isOwnBrand: true, visibilityRate: 64, totalMentions: 20 }),
    brand({ name: 'Nike', competitorId: 'n', visibilityRate: 68, totalMentions: 60 }),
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
          netSentiment={34}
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
  useBrandStore.setState({ brands: [], activeBrandId: null });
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

  it('switches metric: share of voice overall only, sentiment yours only', () => {
    render();
    act(() => tab('shareOfVoice').click());
    expect(container.querySelectorAll('th[data-platform]')).toHaveLength(0);
    expect(rows()).toEqual([
      ['NNike', '75%'],
      ['HHokaYou', '25%'],
    ]);
    act(() => tab('sentiment').click());
    expect(rows()).toEqual([
      ['HHokaYou', '+34'],
      ['NNike', '—'],
    ]);
    expect(container.textContent).toContain("Rivals' tone isn't measured.");
  });

  it('has no Sentiment tab when staff turned the brand’s sentiment off (00622)', () => {
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Hoka', sentimentEnabled: false } as Brand],
      activeBrandId: 'b1',
    });
    render();
    expect(container.querySelector('[data-metric="sentiment"]')).toBeNull();
  });
});
