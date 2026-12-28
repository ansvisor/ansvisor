import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { ColHead, SortableHead } from './_column-heads';

/** A centered column's label sits on the column's center line (owner, 28 Dec 2026). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('column heads', () => {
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

  function render(head: React.ReactNode) {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <table>
            <thead>
              <tr>{head}</tr>
            </thead>
          </table>
        </NextIntlClientProvider>,
      );
    });
    return container.querySelector('th')!;
  }

  const sortable = (active: boolean, centered: boolean, onSort = vi.fn()) => (
    <SortableHead
      centered={centered}
      tooltip="Hint"
      sortKey="mentions"
      activeSort={active ? 'mentions' : null}
      dir="desc"
      onSort={onSort}
    >
      Mentions
    </SortableHead>
  );

  it.each([false, true])('takes the icons out of the flow when centered (sorted: %s)', (active) => {
    const th = render(sortable(active, true));
    expect(th.className).toContain('text-center');
    const icons = [...th.querySelectorAll('svg')];
    expect(icons).toHaveLength(active ? 2 : 1);
    for (const icon of icons) expect(icon.closest('.absolute')).not.toBeNull();
  });

  it('hangs the chevron on the start side and the hint on the end side', () => {
    const th = render(sortable(true, true));
    expect(th.querySelector('button svg')!.closest('.absolute')!.className).toContain('end-full');
    expect(th.querySelector('[data-header-hint]')!.closest('.absolute')!.className).toContain(
      'start-full',
    );
  });

  it('keeps the icons beside the label otherwise', () => {
    const th = render(sortable(true, false));
    expect(th.querySelectorAll('svg')).toHaveLength(2);
    expect(th.querySelector('.absolute')).toBeNull();
  });

  it('still sorts and says how it is sorted', () => {
    const onSort = vi.fn();
    const th = render(sortable(true, true, onSort));
    expect(th.getAttribute('aria-sort')).toBe('descending');
    act(() => th.querySelector('button')!.click());
    expect(onSort).toHaveBeenCalledWith('mentions');
  });

  it('centers a column that does not sort too', () => {
    const th = render(
      <ColHead centered tooltip="Hint">
        Citation position
      </ColHead>,
    );
    expect(th.className).toContain('text-center');
    expect(th.querySelector('svg')!.closest('.absolute')).not.toBeNull();
  });
});
