import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { VisibilityChange } from './_visibility-change';

/** The Visibility column's change on the period before (owner, 22 Dec 2026). */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('VisibilityChange', () => {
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

  async function render(score: number | null, previous: number | null | undefined) {
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <VisibilityChange score={score} previous={previous} />
        </NextIntlClientProvider>,
      );
    });
    return container.querySelector<HTMLElement>('[data-visibility-change]')!;
  }

  it('shows a green arrow and the points gained', async () => {
    const slot = await render(42.5, 38);
    const change = slot.querySelector('[role="img"]')!;
    expect(change.textContent).toBe('4.5');
    expect(change.getAttribute('aria-label')).toBe(
      'Visibility 42.5/100, up from 38 the period before',
    );
    expect(change.className).toContain('text-emerald-600');
    expect(change.querySelector('.lucide-arrow-up')).not.toBeNull();
  });

  it('shows a red arrow and the points lost', async () => {
    const change = (await render(30, 33)).querySelector('[role="img"]')!;
    expect(change.textContent).toBe('3');
    expect(change.getAttribute('aria-label')).toBe(
      'Visibility 30/100, down from 33 the period before',
    );
    expect(change.className).toContain('text-red-600');
  });

  it('keeps its empty slot with no change, or nothing to compare', async () => {
    for (const [score, previous] of [
      [40, 40],
      [40, undefined],
      [40, null],
      [null, 30],
    ] as const) {
      const slot = await render(score, previous);
      expect(slot).not.toBeNull();
      expect(slot.textContent).toBe('');
    }
  });
});
