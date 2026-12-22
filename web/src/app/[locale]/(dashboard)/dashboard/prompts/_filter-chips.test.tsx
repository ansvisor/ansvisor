import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { FilterChips } from './_filter-chips';

/** The filters on now, beside the Tracked table's count (owner, 22 Dec 2026). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('FilterChips', () => {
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

  async function render(chips: Parameters<typeof FilterChips>[0]['chips'], onClear = vi.fn()) {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <FilterChips chips={chips} onClear={onClear} />
        </NextIntlClientProvider>,
      );
    });
    return onClear;
  }

  it('shows nothing with no filter on', async () => {
    await render([]);
    expect(container.innerHTML).toBe('');
  });

  it('names each filter and its choice, with × to take it off', async () => {
    const offStatus = vi.fn();
    await render([
      { key: 'status', name: 'Status', value: 'Active + New', onRemove: offStatus },
      { key: 'performance', name: 'Performance', value: 'Lost', onRemove: vi.fn() },
    ]);
    const chips = [...container.querySelectorAll('[data-filter-chip]')].map((c) => c.textContent);
    expect(chips).toEqual(['Status: Active + New', 'Performance: Lost']);
    const remove = container.querySelector<HTMLButtonElement>(
      '[data-filter-chip="status"] button',
    )!;
    expect(remove.getAttribute('aria-label')).toBe('Remove the Status filter');
    await act(async () => remove.click());
    expect(offStatus).toHaveBeenCalledOnce();
  });

  it('clears every filter at once', async () => {
    const onClear = await render([
      { key: 'stage', name: 'Stage', value: 'Learn · TOFU', onRemove: vi.fn() },
    ]);
    const clear = container.querySelector<HTMLButtonElement>('[data-clear-filters]')!;
    expect(clear.textContent).toBe('Clear filters');
    await act(async () => clear.click());
    expect(onClear).toHaveBeenCalledOnce();
  });
});
