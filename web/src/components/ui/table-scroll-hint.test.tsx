import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Table, TableBody, TableCell, TableRow } from './table';

/**
 * A table with `scrollHint` shows that it scrolls sideways: its scrollbar
 * stays (the `table-scroll` class) and a fade covers each side with columns
 * out of view. jsdom lays nothing out, so the container's sizes are set here.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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

function render(
  scrollHint?: boolean,
  pinned?: { stickyHeader?: boolean; stickyFirstColumn?: boolean },
) {
  act(() =>
    root.render(
      <Table scrollHint={scrollHint} {...pinned}>
        <TableBody>
          <TableRow>
            <TableCell>A wide row</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    ),
  );
}

const scroller = () => container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
const shown = () =>
  [...container.querySelectorAll<HTMLElement>('[data-slot="table-scroll-fade"]')]
    .filter((fade) => fade.hasAttribute('data-shown'))
    .map((fade) => fade.dataset.edge);

/**
 * Sizes the container 600px wide over a 900px table, scrolled `left`, with an
 * up-and-down scrollbar `bar` px wide, and scrolls it.
 */
function scrollTo(left: number, bar = 0) {
  const el = scroller();
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: 600 + bar });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 600 });
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 900 });
  Object.defineProperty(el, 'scrollLeft', { configurable: true, value: left });
  act(() => {
    el.dispatchEvent(new Event('scroll'));
  });
}

describe('a table with scrollHint', () => {
  it('leaves other tables as they were: no frame, no fades, the usual scrollbar', () => {
    render();
    expect(container.querySelector('[data-slot="table-frame"]')).toBeNull();
    expect(container.querySelector('[data-slot="table-scroll-fade"]')).toBeNull();
    expect(scroller().className).not.toContain('table-scroll');
  });

  it('keeps its scrollbar in view, and shows no fade while it fits', () => {
    render(true);
    expect(scroller().className).toContain('table-scroll');
    const fades = container.querySelectorAll('[data-slot="table-scroll-fade"]');
    expect([...fades].map((fade) => fade.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(shown()).toEqual([]);
  });

  it('fades the side with columns out of view, and both in between', () => {
    render(true);
    scrollTo(0);
    expect(shown()).toEqual(['end']);
    scrollTo(150);
    expect(shown()).toEqual(['start', 'end']);
    scrollTo(300);
    expect(shown()).toEqual(['start']);
  });

  it('keeps a pinned first column clear: the start fade shows only below md, where it is not pinned', () => {
    render(true, { stickyHeader: true, stickyFirstColumn: true });
    const fades = [...container.querySelectorAll<HTMLElement>('[data-slot="table-scroll-fade"]')];
    expect(fades.map((fade) => fade.dataset.edge)).toEqual(['start', 'end']);
    expect(fades[0].className).toContain('md:hidden');
    expect(fades[1].className).not.toContain('md:hidden');
    scrollTo(150);
    expect(shown()).toEqual(['start', 'end']);
    scrollTo(300);
    expect(shown()).toEqual(['start']);
  });

  it('without a pinned column no fade hides from md up', () => {
    render(true);
    const fades = [...container.querySelectorAll<HTMLElement>('[data-slot="table-scroll-fade"]')];
    for (const fade of fades) expect(fade.className).not.toContain('md:hidden');
  });

  it('stops the end fade short of an up-and-down scrollbar, so it stays in view', () => {
    render(true, { stickyHeader: true, stickyFirstColumn: true });
    const end = () => container.querySelector<HTMLElement>('[data-edge="end"]')!;
    scrollTo(0);
    expect(end().style.insetInlineEnd).toBe('');
    scrollTo(0, 6);
    expect(end().style.insetInlineEnd).toBe('6px');
  });

  it('reads a right-to-left page, whose scroll runs below 0', () => {
    render(true);
    scrollTo(-150);
    expect(shown()).toEqual(['start', 'end']);
    scrollTo(-300);
    expect(shown()).toEqual(['start']);
  });
});
