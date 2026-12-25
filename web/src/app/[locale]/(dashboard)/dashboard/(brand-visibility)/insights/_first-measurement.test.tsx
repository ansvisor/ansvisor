import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { FirstMeasurementCard } from './_first-measurement';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** A board of `count` brands, yours at `ownAt`; only what the card reads. */
const board = (ownAt: number, count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      ({
        name: i === ownAt ? 'Brewline' : `Rival ${i + 1}`,
        competitorId: i === ownAt ? undefined : `c${i}`,
        score: 40 - i * 2,
        isOwnBrand: i === ownAt,
      }) as unknown as CompetitorComparisonEntry,
  );

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(brands: CompetitorComparisonEntry[]) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FirstMeasurementCard brands={brands} />
      </NextIntlClientProvider>,
    ),
  );
}

describe('the first measurement', () => {
  it('shows the brand next to the top six competitors, its bar in gold, with its rank and the gap to the leader', () => {
    render(board(7, 22));
    const text = container.textContent ?? '';
    expect(text).toContain('First measurement · next to your competitors');
    expect(text).toContain('Visibility score from the first tracking answers');
    expect(text).toContain('#8 / 22');
    expect(text).toContain('Rival 1 scores 14 more');

    const rows = [...container.querySelectorAll('li')];
    expect(rows.map((row) => row.querySelector('span[title]')?.getAttribute('title'))).toEqual([
      'Rival 1',
      'Rival 2',
      'Rival 3',
      'Rival 4',
      'Rival 5',
      'Rival 6',
      'Brewline',
    ]);
    const own = container.querySelector('li[data-own]')!;
    expect(own.querySelector('.bg-gold')).not.toBeNull();
    expect(own.textContent).toContain('26');
    expect(container.querySelectorAll('.bg-gold')).toHaveLength(1);
  });

  it('says the trend line comes from day 3', () => {
    render(board(1, 3));
    const note = container.querySelector('[data-slot="first-measurement-note"]')!;
    expect(note.querySelector('strong')?.textContent).toBe(
      'The trend line appears here from day 3.',
    );
    expect(note.textContent).toContain('A new measurement is added every day');
  });

  it('at #1 says how far ahead of #2 the brand is', () => {
    render(board(0, 3));
    expect(container.textContent).toContain('#1 / 3');
    expect(container.textContent).toContain('You score 2 more than Rival 2');
  });
});
