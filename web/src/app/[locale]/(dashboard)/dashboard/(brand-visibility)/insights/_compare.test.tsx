import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { ComparedPeriods } from '@/lib/insights-compare';
import { CompareFilter, ComparedLine } from './_compare';
import { comparedCard, type Compared } from './compare-format';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const equal: ComparedPeriods = {
  cur: { dayFrom: '2026-12-22', dayTo: '2026-12-28' },
  prev: { dayFrom: '2025-12-22', dayTo: '2025-12-28' },
};
const longer: ComparedPeriods = { ...equal, prev: { dayFrom: '2026-11-01', dayTo: '2026-11-14' } };
const compared = (over: Partial<Compared> = {}): Compared => ({
  periods: equal,
  state: 'ok',
  name: 'Last year',
  samePrompts: 12,
  figures: {},
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const render = (node: ReactNode) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    ),
  );
const line = () => container.querySelector('[data-slot="compared-line"]')!.textContent;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('the line under the filters', () => {
  it('names both periods and how many prompts they share', () => {
    render(<ComparedLine compared={compared()} allTime={false} />);
    expect(line()).toContain('Dec 22, 2026 – Dec 28, 2026');
    expect(line()).toContain('Dec 22, 2025 – Dec 28, 2025');
    expect(line()).toContain('12 prompts answered in both');
    expect(line()).not.toContain('daily averages');
  });

  it('says so when counts compare by daily averages', () => {
    render(<ComparedLine compared={compared({ periods: longer })} allTime={false} />);
    expect(line()).toContain('counts are daily averages');
  });

  it('says why there is nothing to compare', () => {
    render(<ComparedLine compared={compared({ state: 'noData' })} allTime={false} />);
    expect(line()).toContain('No data for Dec 22, 2025 – Dec 28, 2025');
    render(<ComparedLine compared={compared({ state: 'noShared' })} allTime={false} />);
    expect(line()).toContain('No prompt was answered both');
    render(<ComparedLine compared={null} allTime />);
    expect(line()).toContain('All time has no other period');
    render(<ComparedLine compared={null} allTime={false} />);
    expect(line()).toContain('Pick both days');
  });
});

describe('the Compare with filter', () => {
  it('shows the two days only for custom dates', () => {
    const onChange = vi.fn();
    render(<CompareFilter value="year" from="" to="" onChange={onChange} />);
    expect(container.textContent).toContain('Same period last year');
    expect(container.querySelector('[aria-label^="Compare from"]')).toBeNull();
    render(<CompareFilter value="custom" from="2026-11-01" to="" onChange={onChange} />);
    expect(container.querySelector('[aria-label^="Compare from"]')).not.toBeNull();
    expect(container.querySelector('[aria-label^="Compare to"]')).not.toBeNull();
  });
});

describe('a card’s two figures', () => {
  const words = { same: 'About the same', from: (d: string, p: string) => `${d} from ${p}` };
  const t = (key: string, values?: Record<string, string>) =>
    `${key}:${Object.values(values ?? {}).join('|')}`;
  const card = (over: Partial<Compared>, key: Parameters<typeof comparedCard>[1], low = false) =>
    comparedCard(compared(over), key, { t, words: words as never, locale: 'en', low });

  it('says there is no data, with no change and no 0', () => {
    expect(card({}, 'mentions')).toEqual({ sub: 'cardNoData:Last year', delta: null });
  });

  it('writes both and the change between them', () => {
    const figures: Compared['figures'] = {
      visibility: { as: 'score', cur: 44, prev: 38, change: 6 },
      avgPosition: { as: 'position', cur: 3, prev: 2, change: 1 },
    };
    expect(card({ figures }, 'visibility')).toEqual({
      sub: 'card:Last year|38|44',
      delta: { text: 'up from 38', tone: 'good' },
    });
    // A higher position number is worse.
    expect(card({ figures }, 'avgPosition').delta).toMatchObject({ tone: 'bad' });
    // Too few answers: no change, and the card keeps its own "Low sample" line.
    expect(card({ figures }, 'visibility', true)).toEqual({ delta: null });
  });

  it('writes counts of unequal periods per day', () => {
    const figures: Compared['figures'] = {
      mentions: { as: 'count', cur: 10, prev: 10, change: 0 },
    };
    expect(card({ figures, periods: longer }, 'mentions')).toEqual({
      sub: 'cardPerDay:Last year|10|10',
      delta: { text: 'About the same', tone: 'neutral' },
    });
  });
});
