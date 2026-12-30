import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { TrashItem } from '@/lib/trash';

/** Settings › Trash (#4240): what was deleted, restored or deleted for good. */

const actions = vi.hoisted(() => ({
  getTrash: vi.fn(),
  restoreTrashItem: vi.fn(),
  deleteTrashItems: vi.fn(),
}));
vi.mock('@/lib/actions/trash', () => actions);
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));

const { TrashSection } = await import('./trash-section');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const item = (id: string, over: Partial<TrashItem> = {}): TrashItem => ({
  id,
  kind: 'prompt',
  title: `Prompt ${id}`,
  brandId: 'b1',
  brandName: 'Acme',
  deletedBy: 'Ada Admin',
  deletedAt: '2026-12-28T09:00:00Z',
  daysLeft: 28,
  topic: 'Beans',
  prompts: 0,
  ...over,
});
const items = [
  item('p1'),
  item('p2', { daysLeft: 3, topic: null, deletedBy: null }),
  item('t1', { kind: 'topic', title: 'Cold brew', topic: null, prompts: 7 }),
  item('c1', { kind: 'content', title: '', topic: null, brandId: 'b2', brandName: 'Globex' }),
];

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  role.canManage = true;
  toast.success.mockReset();
  toast.error.mockReset();
  actions.getTrash.mockReset().mockResolvedValue({ ok: true, items, total: 4 });
  actions.restoreTrashItem
    .mockReset()
    .mockResolvedValue({ ok: true, kind: 'prompt', waiting: false, lostTopic: false });
  actions.deleteTrashItems.mockReset().mockResolvedValue({ ok: true, deleted: 1 });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = () =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TrashSection />
      </NextIntlClientProvider>,
    ),
  );
const rows = () => [...container.querySelectorAll<HTMLElement>('[data-slot="trash-row"]')];
const button = (name: string, within: ParentNode = document.body) =>
  [...within.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name,
  );
const press = (el: Element | undefined | null) =>
  act(async () => (el as HTMLElement | undefined)?.click());

describe('TrashSection', () => {
  it('lists what was deleted, who by and the days left', async () => {
    await render();
    expect(rows()).toHaveLength(4);
    expect(rows()[0].textContent).toContain('Prompt p1');
    expect(rows()[0].textContent).toContain('Prompt · Beans');
    expect(rows()[0].textContent).toContain('Ada Admin');
    expect(rows()[1].textContent).toContain('Former member');
    expect(rows()[1].textContent).toContain('3 days');
    expect(rows()[1].innerHTML).toContain('text-amber-700');
    expect(rows()[2].textContent).toContain('Topic · had 7 prompts');
    expect(rows()[3].textContent).toContain('Untitled');
    await press(button('Topics · 1'));
    expect(rows()).toHaveLength(1);
  });

  it('is only for the people who may delete, and reads nothing for others', async () => {
    role.canManage = false;
    await render();
    expect(container.textContent).toContain('Only admins and managers');
    expect(actions.getTrash).not.toHaveBeenCalled();
  });

  it('restores one, saying when it waits for a spot and has no topic', async () => {
    actions.restoreTrashItem.mockResolvedValue({
      ok: true,
      kind: 'prompt',
      waiting: true,
      lostTopic: true,
    });
    await render();
    await press(button('Restore', rows()[0]));
    expect(actions.restoreTrashItem).toHaveBeenCalledExactlyOnceWith(items[0]);
    expect(toast.success).toHaveBeenCalledWith('1 item restored', {
      description:
        'A prompt is waiting for a spot: your plan has no room to track it. A prompt has no topic now, as its topic was deleted.',
    });
    expect(actions.getTrash).toHaveBeenCalledTimes(2);
  });

  it('says why one could not be restored', async () => {
    actions.restoreTrashItem.mockResolvedValue({ ok: false, reason: 'role' });
    await render();
    await press(button('Restore', rows()[3]));
    expect(toast.error).toHaveBeenCalledWith("1 item couldn't be restored.", {
      description:
        'Your role lets you delete it but not bring it back. Ask an admin to restore it.',
    });
  });

  it('restores several ticked at once', async () => {
    await render();
    await press(rows()[0].querySelector('[role="checkbox"]'));
    await press(rows()[2].querySelector('[role="checkbox"]'));
    expect(container.textContent).toContain('2 selected');
    await press(button('Restore', container));
    expect(actions.restoreTrashItem).toHaveBeenCalledTimes(2);
    expect(toast.success).toHaveBeenCalledWith('2 items restored', {});
  });

  it('deletes for good only after the confirmation', async () => {
    await render();
    await press(button('Delete Prompt p1 for good'));
    expect(document.body.textContent).toContain("This can't be undone.");
    expect(actions.deleteTrashItems).not.toHaveBeenCalled();
    await press(button('Delete now', document.querySelector('[role="dialog"]')!));
    expect(actions.deleteTrashItems).toHaveBeenCalledExactlyOnceWith(['p1']);
    expect(toast.success).toHaveBeenCalledWith('1 item deleted for good');
  });

  it('says when there is nothing, and when it could not be read', async () => {
    actions.getTrash.mockResolvedValue({ ok: true, items: [], total: 0 });
    await render();
    expect(container.querySelector('[data-slot="trash-empty"]')?.textContent).toContain('30 days');
    act(() => root.unmount());
    root = createRoot(container);
    actions.getTrash.mockRejectedValue(new Error('offline'));
    await render();
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
    expect(button('Try again')).toBeDefined();
  });
});
