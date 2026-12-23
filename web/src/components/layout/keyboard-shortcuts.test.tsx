import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));

const { KeyboardShortcutsDialog } = await import('./keyboard-shortcuts-dialog');

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  push.mockClear();
  // jsdom lays nothing out; every box counts as on screen.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <input type="search" id="menu" />
        <main>
          <button id="button">Button</button>
          <input id="field" />
          <textarea id="area" />
          <div id="editor" contentEditable suppressContentEditableWarning>
            <p id="line">Text</p>
          </div>
          <input type="search" id="search" />
        </main>
        <KeyboardShortcutsDialog />
      </NextIntlClientProvider>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function press(key: string, init: KeyboardEventInit = {}, on: Element = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    on.dispatchEvent(event);
  });
  return event;
}
/** Base UI moves the focus on its next frames. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
const at = (id: string) => document.getElementById(id)!;
const dialog = () => document.querySelector('[role="dialog"]');

describe('KeyboardShortcutsDialog', () => {
  it('opens on ? and lists the shortcuts, with Chat’s', () => {
    expect(dialog()).toBeNull();
    press('?', { shiftKey: true });
    const text = dialog()!.textContent;
    expect(text).toContain('Keyboard shortcuts');
    expect(text).toContain('Open PromptsG then P');
    expect(text).toContain('New chatCtrl ⇧ O');
  });

  it('closes on Esc and gives the focus back', async () => {
    at('button').focus();
    press('?', { shiftKey: true }, at('button'));
    await settle();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    press('Escape', {}, document.activeElement!);
    await settle();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(at('button'));
  });

  it('opens Prompts and Citations on g then p or c', () => {
    press('p');
    press('g');
    press('x');
    press('p');
    expect(push).not.toHaveBeenCalled();
    press('g');
    press('p');
    expect(push).toHaveBeenLastCalledWith('/dashboard/prompts');
    press('g');
    press('c');
    expect(push).toHaveBeenLastCalledWith('/dashboard/citations');
  });

  it('forgets g after a second', () => {
    const now = vi.spyOn(Event.prototype, 'timeStamp', 'get').mockReturnValue(5000);
    press('g');
    now.mockReturnValue(6001);
    press('p');
    expect(push).not.toHaveBeenCalled();
  });

  it('goes to the page’s own search box on /, and leaves the key alone without one', () => {
    expect(press('/').defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(at('search'));
    at('search').remove();
    expect(press('/').defaultPrevented).toBe(false);
  });

  it.each(['field', 'area', 'line', 'search'])('does nothing while typing in %s', (id) => {
    for (const key of ['?', '/', 'g', 'p']) {
      expect(press(key, {}, at(id)).defaultPrevented).toBe(false);
    }
    expect(dialog()).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });

  it('does nothing with a modifier or while a dialog is open', () => {
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) press('?', mod);
    expect(dialog()).toBeNull();
    press('?');
    press('g');
    press('p');
    expect(push).not.toHaveBeenCalled();
  });
});
