import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { CARD_IMAGE_AFTER, CARD_IMAGE_BEFORE } from '@/lib/card-image-events';
import { WINDOW_FIRST_ROWS, WINDOW_OVER } from '@/lib/windowed-rows';
import { WindowedTableBody } from './windowed-table-body';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ROW = 50;
const VIEW = 500;

let container: HTMLDivElement;
let root: Root;

const scroller = () => container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
const drawn = () =>
  [...container.querySelectorAll<HTMLElement>('tr[data-row]')].map((row) =>
    Number(row.dataset.row),
  );

/** jsdom lays nothing out: each row is ROW high, a gap as high as it says, under one scroller. */
function layOut() {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.tagName !== 'TR') return new DOMRect(0, 0, 100, VIEW);
    const height = (row: HTMLElement) =>
      row.dataset.row !== undefined
        ? ROW
        : parseFloat(row.querySelector<HTMLElement>('td')!.style.height);
    const rows = [...this.parentElement!.children] as HTMLElement[];
    const above = rows.slice(0, rows.indexOf(this)).reduce((sum, row) => sum + height(row), 0);
    return new DOMRect(0, above - scroller().scrollTop, 800, height(this));
  });
}

async function render(count: number) {
  const items = Array.from({ length: count }, (_, i) => `p${i}`);
  await act(async () =>
    root.render(
      <div data-card="">
        <Table stickyHeader>
          <TableHeader>
            <TableRow>
              <TableHead>Prompt</TableHead>
            </TableRow>
          </TableHeader>
          <WindowedTableBody items={items} itemKey={(id) => id} layoutKey="prompt" colSpan={1}>
            {(id) => (
              <TableRow>
                <TableCell>
                  <button type="button">{id}</button>
                </TableCell>
              </TableRow>
            )}
          </WindowedTableBody>
        </Table>
      </div>,
    ),
  );
}

async function scrollTo(top: number) {
  await act(async () => {
    scroller().scrollTop = top;
    scroller().dispatchEvent(new Event('scroll'));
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
  vi.restoreAllMocks();
});

describe('WindowedTableBody', () => {
  it('draws a short table whole, with nothing added to its rows', async () => {
    await render(WINDOW_OVER);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(WINDOW_OVER);
    expect(container.querySelector('tbody [aria-rowindex], tbody [aria-hidden]')).toBeNull();
  });

  it('draws a screenful of a long table before it is measured, and room for the rest', async () => {
    await render(1000);
    expect(drawn()).toEqual(Array.from({ length: WINDOW_FIRST_ROWS }, (_, i) => i));
    const gap = container.querySelector<HTMLElement>('tbody tr[aria-hidden] td')!;
    expect(parseFloat(gap.style.height)).toBeGreaterThan(10_000);
  });

  it('draws the rows scrolled to, each with its place in the table', async () => {
    layOut();
    await render(1000);
    expect(drawn()[0]).toBe(0);
    await scrollTo(20_000);
    const rows = drawn();
    expect(rows).toEqual(expect.arrayContaining([400, 405, 410]));
    expect(rows).not.toContain(0);
    expect(rows.length).toBeLessThan(30);
    expect(container.querySelector('[data-row="400"]')?.getAttribute('aria-rowindex')).toBe('402');
    await scrollTo(1000 * ROW - VIEW);
    expect(drawn().at(-1)).toBe(999);
  });

  it('keeps the row that has the focus as the table scrolls away from it', async () => {
    layOut();
    await render(1000);
    const button = container.querySelector<HTMLElement>('[data-row="3"] button')!;
    await act(async () => button.focus());
    await scrollTo(20_000);
    expect(drawn()[0]).toBe(3);
    expect(drawn()[1]).toBeGreaterThan(300);
    expect(document.activeElement).toBe(button);
  });

  it('steps back when a filter leaves fewer rows than it was scrolled to', async () => {
    layOut();
    await render(1000);
    await scrollTo(40_000);
    scroller().scrollTop = 0;
    await render(60);
    expect(drawn()[0]).toBe(0);
    expect(Math.max(...drawn())).toBeLessThan(60);
  });

  it("draws the first rows for a picture of the card, wherever it's scrolled to", async () => {
    layOut();
    await render(1000);
    await scrollTo(20_000);
    const card = container.querySelector('[data-card]')!;
    await act(async () => {
      card.dispatchEvent(new CustomEvent(CARD_IMAGE_BEFORE));
      // At once: the card is copied right after.
      expect(drawn().slice(0, 21)).toEqual(Array.from({ length: 21 }, (_, i) => i));
      card.dispatchEvent(new CustomEvent(CARD_IMAGE_AFTER));
    });
    expect(drawn()[0]).toBeGreaterThan(300);
  });
});
