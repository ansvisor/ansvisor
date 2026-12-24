import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * New action (owner's mockup, 7 Dec 2026): only a title is needed; the form
 * sends its category, level, tasks (one still in its box too), the prompts
 * and pages it is about, the assignee and due date, with one key per opening.
 */

const server = vi.hoisted(() => ({
  createAction: vi.fn(),
  getBrandPrompts: vi.fn(),
}));
vi.mock('@/lib/actions/action-center', () => ({ createAction: server.createAction }));
vi.mock('@/lib/actions/tracking', () => ({ getBrandPrompts: server.getBrandPrompts }));
const toasts = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('sonner', () => {
  const toast = (text: string) => toasts.calls.push(text);
  toast.success = (text: string) => toasts.calls.push(text);
  toast.error = (text: string) => toasts.calls.push(`error: ${text}`);
  return { toast };
});

const { NewActionSheet } = await import('./new-action-sheet');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onOpenChange = vi.fn();
const onCreated = vi.fn();

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <NewActionSheet
          open
          onOpenChange={onOpenChange}
          brandId="b1"
          members={[]}
          onCreated={onCreated}
        />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}

const el = <T extends HTMLElement>(name: string) =>
  document.querySelector<T>(`[data-action="newAction.${name}"]`)!;

/** Types into a controlled input as React hears it. */
async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  toasts.calls = [];
  server.getBrandPrompts.mockResolvedValue([
    { id: 'p1', text: 'best crm for agencies' },
    { id: 'p2', text: 'agency crm pricing' },
  ]);
  server.createAction.mockResolvedValue({ actionId: 'act-new', actionNo: 97 });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

describe('NewActionSheet', () => {
  it('waits for a title before Create action', async () => {
    await render();
    expect(el<HTMLButtonElement>('create').disabled).toBe(true);
    await type(el('title'), 'Pu');
    expect(el<HTMLButtonElement>('create').disabled).toBe(true);
    await type(el('title'), 'Publish the pricing comparison page');
    expect(el<HTMLButtonElement>('create').disabled).toBe(false);
  });

  it('sends what was filled in, then says its number and hands it back', async () => {
    await render();
    expect(server.getBrandPrompts).toHaveBeenCalledWith('b1');
    await type(el('title'), 'Publish the pricing comparison page');
    // A level and a category.
    const press = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find(
        (b) => b.textContent === label,
      )!;
    await act(async () => press('High').click());
    await act(async () => press('Compete').click());
    expect(press('High').getAttribute('aria-pressed')).toBe('true');
    // One task added, one still in its box.
    await type(el('task'), 'Draft the comparison');
    await act(async () => el('addTask').click());
    await type(el('task'), 'Publish and link it');
    // A prompt picked from the search, and a page.
    await type(el('promptSearch'), 'pricing');
    const picks = document.querySelectorAll<HTMLButtonElement>(
      '[data-action="newAction.pickPrompt"]',
    );
    expect([...picks].map((b) => b.textContent)).toEqual(['agency crm pricing']);
    await act(async () => picks[0].click());
    await type(el('page'), '/pricing/agencies');
    await act(async () => {
      el('page').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    await act(async () => el('create').click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(server.createAction).toHaveBeenCalledWith({
      brandId: 'b1',
      title: 'Publish the pricing comparison page',
      category: 'compete',
      priority: 'high',
      tasks: ['Draft the comparison', 'Publish and link it'],
      promptIds: ['p2'],
      pages: ['/pricing/agencies'],
      assigneeId: null,
      dueDate: null,
      idempotencyKey: expect.stringMatching(/^manual-/),
    });
    expect(toasts.calls).toEqual(['AC-97 added']);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onCreated).toHaveBeenCalledWith({ actionId: 'act-new', actionNo: 97 });
  });

  it('says so and stays open when the action cannot be added', async () => {
    server.createAction.mockRejectedValueOnce(new Error('boom'));
    await render();
    await type(el('title'), 'Publish the pricing comparison page');
    await act(async () => el('create').click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(toasts.calls[0]).toMatch(/^error: /);
    expect(onCreated).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
