import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import de from '../../../../../../messages/de.json';
import en from '../../../../../../messages/en.json';
import tr from '../../../../../../messages/tr.json';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { WindowedTableBody } from '@/components/ui/windowed-table-body';
import { ACTIONS_COLUMN, PROMPT_COLUMN_MIN, textWidth } from '@/lib/prompt-column-widths';
import { PROMPT_COLUMNS, type TableColumnId } from '@/lib/prompt-table-columns';
import { TableWidths, useTableWidths } from './_table-widths';

/** The columns stay where they are however far the table is scrolled (owner, 28 Dec 2026). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const ALL: TableColumnId[] = [...PROMPT_COLUMNS, 'loc:visibility:US', 'loc:mentions:DE'];
const LOCALES = { en, de, tr };
type Locale = keyof typeof LOCALES;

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
  vi.restoreAllMocks();
});

function Harness({ columns, rows }: { columns: TableColumnId[]; rows: string[] }) {
  const { widths, minWidth } = useTableWidths(columns);
  return (
    <Table stickyHeader className="table-fixed" style={{ minWidth }}>
      <TableWidths widths={widths} />
      <TableHeader>
        <TableRow>
          <TableHead>Prompt</TableHead>
          {columns.map((id) => (
            <TableHead key={id}>{id}</TableHead>
          ))}
          <TableHead />
        </TableRow>
      </TableHeader>
      {rows.length > 0 ? (
        <WindowedTableBody
          items={rows}
          itemKey={(row) => row}
          layoutKey={columns.join(',')}
          colSpan={columns.length + 2}
          fixedColumns
        >
          {(row) => (
            <TableRow>
              <TableCell>{row}</TableCell>
            </TableRow>
          )}
        </WindowedTableBody>
      ) : (
        <TableBody />
      )}
    </Table>
  );
}

function render(columns: TableColumnId[], rows: string[] = [], locale: Locale = 'en') {
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={LOCALES[locale]} timeZone="UTC">
        <Harness columns={columns} rows={rows} />
      </NextIntlClientProvider>,
    ),
  );
  const cols = [...container.querySelectorAll('col')].map((col) => col.style.width);
  return { cols, minWidth: container.querySelector('table')!.style.minWidth };
}

describe('the table’s column widths', () => {
  it.each(Object.keys(LOCALES) as Locale[])('sets every shown column but Prompt (%s)', (locale) => {
    const { cols, minWidth } = render(ALL, [], locale);
    expect(cols).toHaveLength(ALL.length + 2);
    expect(cols[0]).toBe('');
    for (const width of cols.slice(1)) expect(parseFloat(width)).toBeGreaterThan(40);
    expect(cols.at(-1)).toBe(`${ACTIONS_COLUMN}px`);
    const sum = cols.slice(1).reduce((total, width) => total + parseFloat(width), 0);
    expect(minWidth).toBe(`${sum + PROMPT_COLUMN_MIN}px`);
  });

  it('gives the same widths whichever rows are drawn', () => {
    const none = render(ALL).cols;
    expect(render(ALL, ['a']).cols).toEqual(none);
    expect(render(ALL, ['b', 'A much longer made-up prompt '.repeat(9)]).cols).toEqual(none);
  });

  it('measures no heading from the rows, as a long table scrolls', async () => {
    // A row further down is laid out wider than the first ones.
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
    const wide = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    wide.mockReturnValue(new DOMRect(0, 0, 100, 50));
    render(
      ALL,
      Array.from({ length: 300 }, (_, i) => `p${i}`),
    );
    wide.mockReturnValue(new DOMRect(0, 0, 260, 50));
    const scroller = container.querySelector<HTMLElement>('[data-slot="table-container"]')!;
    await act(async () => {
      scroller.scrollTop = 4000;
      scroller.dispatchEvent(new Event('scroll'));
    });
    for (const th of container.querySelectorAll('th')) expect(th.style.width).toBe('');
  });

  it('leaves out a hidden column, and keeps the others as they were', () => {
    const all = render(ALL).cols;
    const at = ALL.indexOf('topic');
    const without = render(ALL.filter((id) => id !== 'topic')).cols;
    expect(without).toEqual(all.filter((_, i) => i !== at + 1));
  });

  it('gives a longer heading more room in its language', () => {
    const lastRun = (locale: Locale) => parseFloat(render(['lastRun'], [], locale).cols[1]);
    expect(lastRun('de')).toBeGreaterThan(lastRun('en'));
    expect(lastRun('de')).toBeGreaterThan(textWidth(de.prompts.columns.labels.lastRun, 14));
  });
});
