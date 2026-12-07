import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { PanelSizeButtons, useSheetSize } from './panel-size';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function Panel() {
  const sheet = useSheetSize('action');
  return (
    <div data-testid="sheet" className={sheet.className} style={sheet.style}>
      <PanelSizeButtons size={sheet.size} onResize={sheet.resize} />
    </div>
  );
}

function render() {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Panel />
      </NextIntlClientProvider>,
    ),
  );
}

const button = (size: string) =>
  container.querySelector<HTMLButtonElement>(`[data-action="sheet.size"][data-psize="${size}"]`)!;
const sheet = () => container.querySelector<HTMLDivElement>('[data-testid="sheet"]')!;

describe('PanelSizeButtons', () => {
  it('opens compact, with the panel own classes left alone', () => {
    render();
    expect(button('compact').getAttribute('aria-pressed')).toBe('true');
    expect(button('wide').getAttribute('aria-label')).toBe('Wide');
    expect(sheet().className).toBe('');
  });

  it('widens the panel, remembers it, and Full screen again goes back', () => {
    render();
    act(() => button('wide').click());
    expect(sheet().style.getPropertyValue('--sheet-width')).toBe('min(960px, calc(100vw - 240px))');
    expect(window.localStorage.getItem('ansvisor.sheetSize.action')).toBe('wide');
    // Important, so the sheet's own later max-width can't keep it compact (seen on prod 12-07).
    expect(sheet().className).toContain('max-w-none!');
    expect(sheet().className).toContain('w-(--sheet-width)!');

    act(() => button('full').click());
    expect(button('full').getAttribute('aria-pressed')).toBe('true');
    act(() => button('full').click());
    expect(button('wide').getAttribute('aria-pressed')).toBe('true');
  });

  it('opens at the size picked last time', () => {
    window.localStorage.setItem('ansvisor.sheetSize.action', 'full');
    render();
    expect(button('full').getAttribute('aria-pressed')).toBe('true');
  });
});
