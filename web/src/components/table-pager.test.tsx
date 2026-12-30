import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../messages/en.json';
import {
  parsePageSize,
  TablePager,
  PAGE_SIZE_OPTIONS,
  SHORT_PAGE_SIZE_OPTIONS,
} from './table-pager';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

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

function renderPager(props: Partial<Parameters<typeof TablePager>[0]>) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TablePager
          page={0}
          totalPages={1}
          total={80}
          start={0}
          end={80}
          onPage={() => {}}
          {...props}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('parsePageSize', () => {
  it('takes only the offered sizes', () => {
    expect(PAGE_SIZE_OPTIONS).toEqual([50, 100, 250, 500, 1000]);
    expect(parsePageSize('250')).toBe(250);
    expect(parsePageSize('1000')).toBe(1000);
    expect(parsePageSize('99')).toBeNull();
    expect(parsePageSize(null)).toBeNull();
    expect(parsePageSize('abc')).toBeNull();
  });

  it('takes ten only for a list that offers it', () => {
    expect(SHORT_PAGE_SIZE_OPTIONS).toEqual([10, 50, 100, 250, 500, 1000]);
    expect(parsePageSize('10')).toBeNull();
    expect(parsePageSize('10', SHORT_PAGE_SIZE_OPTIONS)).toBe(10);
  });
});

describe('TablePager', () => {
  it('hides on a single page without a size choice', () => {
    renderPager({});
    expect(container.textContent).toBe('');
  });

  it('keeps the size choice on one page while there are more rows than 50', () => {
    renderPager({ pageSize: 100, onPageSize: () => {} });
    expect(container.textContent).toContain('Rows per page');
  });

  it('hides when every row fits the smallest size', () => {
    renderPager({ total: 40, end: 40, pageSize: 100, onPageSize: () => {} });
    expect(container.textContent).toBe('');
  });

  it('shows pages without the choice when none is offered', () => {
    renderPager({ totalPages: 3, total: 250, end: 100 });
    expect(container.textContent).toContain('Next');
    expect(container.textContent).not.toContain('Rows per page');
  });
});
