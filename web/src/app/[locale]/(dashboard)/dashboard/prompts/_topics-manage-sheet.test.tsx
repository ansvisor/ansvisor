import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * Manage topics' rename in place: the pencil opens the name as a field,
 * Enter or leaving the field saves it, Esc cancels without closing the
 * sheet. It saves through the brand page's updateTopic, and only a real
 * change of name reaches it.
 */

const actions = vi.hoisted(() => ({
  getTopics: vi.fn(),
  createTopic: vi.fn(),
  updateTopic: vi.fn(),
}));
vi.mock('@/lib/actions/topic', () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { TopicsManageSheet } = await import('./_topics-manage-sheet');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onOpenChange = vi.fn();
const onChanged = vi.fn();
const onDelete = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  actions.getTopics.mockResolvedValue([
    { id: 't1', brandId: 'b1', name: 'Espresso', isActive: true, createdAt: '' },
    { id: 't2', brandId: 'b1', name: 'Cold brew', isActive: true, createdAt: '' },
  ]);
  actions.updateTopic.mockImplementation(async (id: string, name: string) => ({
    id,
    brandId: 'b1',
    name,
    isActive: true,
    createdAt: '',
  }));
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(hidden: Set<string> = new Set()) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked: false, reason: 'ended', adminName: null, openUpgrade: vi.fn() }}
        >
          <TopicsManageSheet
            open
            onOpenChange={onOpenChange}
            brandId="b1"
            canManage
            focusAdd={false}
            hidden={hidden}
            version={0}
            onChanged={onChanged}
            onDelete={onDelete}
          />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

const sheet = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]')!;
const button = (name: string) =>
  [...sheet().querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.getAttribute('aria-label') === name,
  );
const field = () => sheet().querySelector<HTMLInputElement>('input[aria-label^="New name for"]');

async function rename(name: string, value: string) {
  await act(async () => button(`Rename ${name}`)!.click());
  const input = field()!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return input;
}
const press = (el: HTMLElement, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
const blur = (el: HTMLElement) =>
  act(async () => {
    el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  });

describe('renaming a topic in Manage topics', () => {
  it('saves when the field is left', async () => {
    await render();
    const input = await rename('Cold brew', 'Iced coffee');
    await blur(input);
    expect(actions.updateTopic).toHaveBeenCalledExactlyOnceWith('t2', 'Iced coffee');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(field()).toBeNull();
  });

  it('cancels with Esc, keeping the old name and the sheet open', async () => {
    await render();
    const input = await rename('Espresso', 'Ristretto');
    await press(input, 'Escape');
    expect(field()).toBeNull();
    expect(sheet().textContent).toContain('Espresso');
    expect(onOpenChange).not.toHaveBeenCalled();
    // The field going doesn't save it after all.
    await blur(input);
    expect(actions.updateTopic).not.toHaveBeenCalled();
    // Back on the row's pencil, for the keyboard.
    expect(document.activeElement).toBe(button('Rename Espresso'));
  });

  it("calls nothing when the name didn't change or was emptied", async () => {
    await render();
    await press(await rename('Espresso', ' Espresso '), 'Enter');
    expect(field()).toBeNull();
    await blur(await rename('Espresso', '   '));
    expect(field()).toBeNull();
    expect(actions.updateTopic).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("refuses another topic's name, and keeps the field open to fix it", async () => {
    await render();
    await press(await rename('Espresso', 'cold BREW'), 'Enter');
    expect(toast.error).toHaveBeenCalledWith('This topic already exists');
    expect(actions.updateTopic).not.toHaveBeenCalled();
    expect(field()).not.toBeNull();
  });

  it("says the server's refusal and keeps the field when the save fails", async () => {
    actions.updateTopic.mockRejectedValueOnce(new Error('Topic names are 60 characters at most.'));
    await render();
    await press(await rename('Espresso', 'Ristretto'), 'Enter');
    expect(toast.error).toHaveBeenCalledWith('Topic names are 60 characters at most.');
    expect(field()).not.toBeNull();
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe('the list in Manage topics', () => {
  it('leaves out topics deleted on the tab, and counts the rest', async () => {
    await render(new Set(['t1']));
    expect(sheet().textContent).not.toContain('Espresso');
    expect(sheet().textContent).toContain('Cold brew');
    expect(sheet().textContent).toContain('1 topic');
  });

  it("hands a topic's trash to the tab's delete", async () => {
    await render();
    await act(async () => button('Delete Cold brew')!.click());
    expect(onDelete).toHaveBeenCalledExactlyOnceWith({ id: 't2', name: 'Cold brew' });
  });

  it('says there are none yet', async () => {
    actions.getTopics.mockResolvedValue([]);
    await render();
    expect(sheet().textContent).toContain('No topics yet.');
  });
});
