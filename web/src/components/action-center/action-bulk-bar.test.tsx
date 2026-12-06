import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { ActionBulkBar } from './action-bulk-bar';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onDismiss = vi.fn();
const onDelete = vi.fn();
const onClear = vi.fn();
const openUpgrade = vi.fn();

function render(titles: string[], { isLocked = false, busy = false } = {}) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ActionBulkBar
            titles={titles}
            busy={busy}
            onDismiss={onDismiss}
            onDelete={onDelete}
            onClear={onClear}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const button = (name: string) =>
  container.querySelector<HTMLButtonElement>(`[data-action="actions.${name}"]`)!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const titles = (n: number) => Array.from({ length: n }, (_, i) => `Action ${i + 1}`);

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

describe('ActionBulkBar', () => {
  it('shows nothing with no row ticked', () => {
    render([]);
    expect(container.textContent).toBe('');
  });

  it('says how many are ticked, and Clear clears them', async () => {
    render(titles(3));
    expect(container.textContent).toContain('3 selected');
    await act(async () => button('bulkClear').click());
    expect(onClear).toHaveBeenCalled();
  });

  it('asks once before deleting, naming five and counting the rest', async () => {
    render(titles(7));
    await act(async () => button('bulkDelete').click());
    expect(onDelete).not.toHaveBeenCalled();
    const text = dialog()!.textContent;
    expect(text).toContain('Delete 7 actions?');
    expect(text).toContain('Action 5');
    expect(text).not.toContain('Action 6');
    expect(text).toContain('and 2 more');
    expect(text).toContain('they stay under Dismissed');
    await act(async () =>
      document.querySelector<HTMLElement>('[data-action="actions.bulkDeleteConfirm"]')!.click(),
    );
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('asks why once before dismissing them all', async () => {
    render(titles(2));
    await act(async () => button('bulkDismiss').click());
    expect(dialog()!.textContent).toContain('Why dismiss it?');
    const choice = [...dialog()!.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith("It's already done"),
    )!;
    await act(async () => choice.click());
    expect(onDismiss).toHaveBeenCalledWith('already_done');
  });

  it('waits while a change is on its way', () => {
    render(titles(2), { busy: true });
    expect(button('bulkDelete').disabled).toBe(true);
    expect(button('bulkDismiss').disabled).toBe(true);
  });

  it('changes nothing on a read-only workspace: the upgrade dialog instead', async () => {
    render(titles(2), { isLocked: true });
    await act(async () => button('bulkDelete').click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Deleting actions needs a plan');
    expect(dialog()).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });
});
