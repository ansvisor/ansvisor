import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';
import type { AnswerPlaces, PlaceRow } from '@/lib/answer-place';

vi.mock('@/lib/visibility-reads', () => ({ getMentionsAnswerPlace: vi.fn() }));

import { AnswerPlaceView } from './_answer-place';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (key: string, name: string | null, over: Partial<PlaceRow> = {}): PlaceRow => ({
  key,
  name,
  named: 110,
  read: 110,
  counts: { beginning: 50, middle: 30, end: 20 },
  same: { beginning: 50, placed: 100 },
  before: { beginning: 40, placed: 100 },
  ...over,
});
const places: AnswerPlaces = {
  countedFrom: null,
  previousComplete: true,
  platforms: [
    row('chatgpt-web', null),
    row('claude', null, { counts: { beginning: 4, middle: 3, end: 1 } }),
  ],
  brands: [row('', null), ...Array.from({ length: 7 }, (_, i) => row(`c${i}`, `Rival ${i}`))],
};

let container: HTMLDivElement;
let root: Root;
const render = (value: AnswerPlaces | null, stale = false) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AnswerPlaceView places={value} brand="Acme" stale={stale} />
      </NextIntlClientProvider>,
    ),
  );
const line = (key: string) => container.querySelector(`[data-place-row="${key}"]`)!;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AnswerPlaceView', () => {
  it('says how often your name comes first, by platform and beside competitors', () => {
    render(places);
    expect(container.textContent).toContain(
      'In 50% of the 100 answers that name you, your name comes at the beginning.',
    );
    expect(line('chatgpt-web').textContent).toBe('ChatGPT50%was 40%');
    expect(line('own').textContent).toContain('Acme');
    expect(
      line('chatgpt-web').querySelector('[data-slot="place-bar"]')!.getAttribute('aria-label'),
    ).toBe('At the beginning 50%, In the middle 30%, At the end 20%');
    expect(unnamedControls(container)).toEqual([]);
    expect(prohibitedLabels(container)).toEqual([]);
  });

  it('marks fewer than 20 answers as a low sample, with no share', () => {
    render(places);
    expect(line('claude').textContent).toContain('Low sample · 8 responses');
    expect(line('claude').textContent).not.toContain('%');
  });

  it('shows five competitors, then all of them', () => {
    render(places);
    expect(
      container.querySelectorAll(
        '[data-place-row^="c"]:not([data-place-row="chatgpt-web"]):not([data-place-row="claude"])',
      ),
    ).toHaveLength(5);
    const more = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show all',
    )!;
    act(() => more.click());
    expect(line('c6')).not.toBeNull();
  });

  it('says from which day it counts, and compares nothing, while days are unread', () => {
    render({ ...places, countedFrom: '2026-12-28' });
    expect(container.textContent).toContain('Counted since Dec 28');
    expect(container.textContent).not.toContain('was 40%');
    render({ ...places, previousComplete: false });
    expect(container.textContent).not.toContain('was 40%');
    render(places, true);
    expect(container.textContent).not.toContain('was 40%');
  });

  it('says so when nothing was read yet, and shows nothing without data', () => {
    const unread = (r: PlaceRow) => ({
      ...r,
      read: 0,
      counts: { beginning: 0, middle: 0, end: 0 },
    });
    render({
      ...places,
      platforms: places.platforms.map(unread),
      brands: places.brands.map(unread),
    });
    expect(container.textContent).toContain('from your next tracking run on');
    render(null);
    expect(container.textContent).toBe('');
  });
});
