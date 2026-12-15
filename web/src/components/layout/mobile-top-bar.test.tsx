import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MobileTopBar, nextTopBarState, type TopBarState } from './mobile-top-bar';

/**
 * The phone's top bar hides as the dashboard scrolls down and comes back as
 * it scrolls up; near the top it always shows.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** The bar's state after scrolling through each position in turn, from the top. */
function after(...ys: number[]): TopBarState {
  return ys.reduce(nextTopBarState, { hidden: false, anchor: 0 });
}

describe('nextTopBarState', () => {
  it('hides the bar once the page scrolls down past the top', () => {
    expect(after(40).hidden).toBe(false);
    expect(after(40, 120).hidden).toBe(true);
  });

  it('brings it back as soon as the page scrolls up', () => {
    expect(after(300, 600, 590).hidden).toBe(false);
  });

  it('ignores moves of a few pixels either way', () => {
    expect(after(200, 600, 596).hidden).toBe(true);
    expect(after(200, 600, 590, 595).hidden).toBe(false);
  });

  it('measures the turn back from the furthest point', () => {
    // Down to 900 in small steps, then up 10px: it shows again.
    expect(after(200, 600, 700, 800, 900, 890).hidden).toBe(false);
  });

  it('always shows the bar near the top', () => {
    expect(after(300, 600, 64).hidden).toBe(false);
    expect(after(300, 600, 0).hidden).toBe(false);
  });
});

describe('MobileTopBar', () => {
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

  function scrollMain(y: number) {
    const main = container.querySelector<HTMLElement>('[data-slot="dashboard-main"]')!;
    act(() => {
      main.scrollTop = y;
      main.dispatchEvent(new Event('scroll'));
    });
  }

  it('slides up as the dashboard scrolls down, and back as it scrolls up', () => {
    act(() =>
      root.render(
        <>
          <MobileTopBar>
            <button type="button">Menu</button>
          </MobileTopBar>
          <main data-slot="dashboard-main" />
        </>,
      ),
    );
    const bar = container.querySelector<HTMLElement>('[data-slot="mobile-top-bar"]')!;
    expect(bar.className).toContain('md:hidden');
    expect(bar.className).toContain('data-hidden:-mt-16');
    expect(bar.hasAttribute('data-hidden')).toBe(false);

    scrollMain(200);
    expect(bar.hasAttribute('data-hidden')).toBe(true);
    scrollMain(150);
    expect(bar.hasAttribute('data-hidden')).toBe(false);
    scrollMain(400);
    expect(bar.hasAttribute('data-hidden')).toBe(true);
    scrollMain(0);
    expect(bar.hasAttribute('data-hidden')).toBe(false);
  });

  it('also hides for a scroller inside the page, such as a table with a pinned header', () => {
    act(() =>
      root.render(
        <>
          <MobileTopBar>
            <button type="button">Menu</button>
          </MobileTopBar>
          <main data-slot="dashboard-main">
            <div data-testid="table" />
          </main>
        </>,
      ),
    );
    const bar = container.querySelector<HTMLElement>('[data-slot="mobile-top-bar"]')!;
    const table = container.querySelector<HTMLElement>('[data-testid="table"]')!;
    const scrollTable = (y: number) =>
      act(() => {
        table.scrollTop = y;
        table.dispatchEvent(new Event('scroll'));
      });
    scrollTable(0);
    scrollTable(200);
    expect(bar.hasAttribute('data-hidden')).toBe(true);
    scrollTable(150);
    expect(bar.hasAttribute('data-hidden')).toBe(false);
  });
});
