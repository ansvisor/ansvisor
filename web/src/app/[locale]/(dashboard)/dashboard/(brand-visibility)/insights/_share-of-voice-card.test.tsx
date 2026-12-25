import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonEntry, ShareOfVoiceData } from '@/lib/actions/tracking';
import { ShareOfVoiceCard } from './_share-of-voice-card';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const brand = (over: Partial<CompetitorComparisonEntry>) =>
  ({ isOwnBrand: false, totalMentions: 0, ...over }) as CompetitorComparisonEntry;

const brands = [
  brand({ name: 'Hoka', isOwnBrand: true, totalMentions: 25, shareChange: 3, leadPrompts: 4 }),
  brand({ name: 'Nike', competitorId: 'n', totalMentions: 75, shareChange: -2.5, leadPrompts: 11 }),
];
const sov: ShareOfVoiceData = {
  overallSov: 25,
  overallSovChange: 3,
  byPlatform: [],
  trend: [
    { date: 'Dec 1', brandSov: 20, competitorSov: 80 },
    { date: 'Dec 21', brandSov: 25, competitorSov: 75 },
  ],
};

let container: HTMLDivElement;
let root: Root;

function render(list = brands, data: ShareOfVoiceData | null = sov) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ShareOfVoiceCard brands={list} sov={data} entities={[]} />
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ShareOfVoiceCard', () => {
  it('shows your share in the donut, the trend and the leaderboard', () => {
    render();
    expect(container.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe(
      'Your share of voice: 25%',
    );
    expect(container.querySelector('[data-slot="sov-trend"]')).not.toBeNull();
    const rows = [...container.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].map((td) => td.textContent),
    );
    // The name cell starts with the logo's initials, its fallback while the image loads.
    expect(rows).toEqual([
      ['1', 'NNike', '75', '75%', 'was 77.5%', '11 prompts'],
      ['2', 'HHokaYou', '25', '25%', 'was 22%', '4 prompts'],
    ]);
    expect(container.querySelector('[data-slot="sov-next-step"]')?.textContent).toBe(
      'Nike leads on 11 prompts, more than any brand: its answers are where your share can grow.',
    );
  });

  it('leaves the Leads on column out when it was not read, and the trend without days', () => {
    render(
      brands.map((b) => ({ ...b, leadPrompts: null })),
      { ...sov, trend: [] },
    );
    expect(container.textContent).not.toContain('Leads on');
    expect(container.querySelector('[data-slot="sov-trend"]')).toBeNull();
    expect(container.querySelector('[data-slot="sov-next-step"]')).toBeNull();
  });

  it('shows nothing when no brand is named', () => {
    render([brand({ name: 'Hoka', isOwnBrand: true })]);
    expect(container.querySelector('[data-slot="sov-card"]')).toBeNull();
  });
});
