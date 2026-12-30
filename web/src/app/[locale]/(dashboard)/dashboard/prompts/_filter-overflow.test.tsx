import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { FilterOverflow, fitCount, type OverflowFilter } from './_filter-overflow';

/** The Tracked table's filters on one line, the rest in More (owner, 22 Dec 2026). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('fitCount', () => {
  it('keeps every filter when they all fit, with no room for More', () => {
    expect(fitCount([100, 100, 100], 312, 70, 1)).toBe(3);
  });

  it('moves filters from the end into More, leaving room for its button', () => {
    // 100 + 6 + 100 = 206; with More (70 + 6) that is 282, under 300. A third doesn't fit.
    expect(fitCount([100, 100, 100, 100], 300, 70, 1)).toBe(2);
  });

  it('keeps the pinned filters while they fit beside More, and only the first on a phone', () => {
    // 100 + 6 + 100 + 6 + 70 = 282.
    expect(fitCount([100, 100, 100], 282, 70, 2)).toBe(2);
    expect(fitCount([100, 100, 100], 281, 70, 2)).toBe(1);
    expect(fitCount([200, 200, 200], 150, 70, 2)).toBe(1);
    expect(fitCount([200], 50, 70, 2)).toBe(1);
  });

  it('stops at the first filter that does not fit, keeping the order', () => {
    // The third (wide) doesn't fit, so the narrow fourth goes into More too.
    expect(fitCount([80, 80, 300, 20], 300, 60, 1)).toBe(2);
  });
});

describe('FilterOverflow', () => {
  let container: HTMLDivElement;
  let root: Root;
  const restore: Array<() => void> = [];

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    restore.splice(0).forEach((undo) => undo());
  });

  /** Lay the line out `lineWidth` wide, each filter 100 wide. */
  function layout(lineWidth: number) {
    const clientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!;
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-filter-line') ? lineWidth : 0;
      },
    });
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const width = this.dataset.filterKey
          ? 100
          : this.hasAttribute('data-more-filters')
            ? 70
            : 0;
        return {
          width,
          height: 32,
          top: 0,
          left: 0,
          right: width,
          bottom: 32,
          x: 0,
          y: 0,
        } as DOMRect;
      });
    restore.push(() => {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      void clientWidth;
      rect.mockRestore();
    });
  }

  const filters = (workActive = false): OverflowFilter[] => [
    { key: 'status', node: <button type="button">Active + New</button> },
    { key: 'performance', node: <button type="button">Performance</button> },
    { key: 'stage', node: <button type="button">All stages</button> },
    { key: 'work', active: workActive, node: <button type="button">All work</button> },
  ];

  async function render(list: OverflowFilter[]) {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <FilterOverflow pinned={2} filters={list} />
        </NextIntlClientProvider>,
      );
    });
  }

  const inLine = () =>
    [...container.querySelectorAll<HTMLElement>('[data-filter-key]')].map(
      (el) => el.dataset.filterKey,
    );
  const more = () => container.querySelector<HTMLButtonElement>('[data-more-filters]');

  it('shows every filter and no More without a layout', async () => {
    await render(filters());
    expect(inLine()).toEqual(['status', 'performance', 'stage', 'work']);
    expect(more()).toBeNull();
  });

  it('moves the filters that do not fit into More, Work first', async () => {
    layout(400);
    await render(filters());
    // 3 × 100 + 2 gaps = 312, plus More (6 + 70) = 388: the fourth, Work, moves.
    expect(inLine()).toEqual(['status', 'performance', 'stage']);
    expect(more()?.textContent).toBe('More');
    expect(more()?.querySelector('[data-more-active]')).toBeNull();

    await act(async () => more()!.click());
    const moved = document.querySelector('[data-filter-key-more="work"]');
    expect(moved?.textContent).toBe('All work');
  });

  it('keeps only the first filter beside More on a very narrow line', async () => {
    layout(200);
    await render(filters());
    expect(inLine()).toEqual(['status']);
  });

  it('keeps the filters marked for it in More, however much room there is', async () => {
    layout(2000);
    await render(filters(true).map((f) => (f.key === 'work' ? { ...f, inMore: true } : f)));
    expect(inLine()).toEqual(['status', 'performance', 'stage']);
    // It follows the last filter, and is gold with the choice inside it.
    expect(more()!.previousElementSibling?.getAttribute('data-filter-key')).toBe('stage');
    expect(more()!.className).toContain('border-gold');
  });

  it('marks More when a filter inside it is on, with no count', async () => {
    layout(400);
    await render(filters(true));
    const dot = more()?.querySelector('[data-more-active]');
    expect(dot?.textContent).toBe('A filter in More is on');
    expect(more()?.textContent).not.toMatch(/\d/);
  });
});
