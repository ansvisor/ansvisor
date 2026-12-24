import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { Sheet, SheetContent, SheetTitle } from './sheet';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** The close button's hidden text comes from the messages. */
const withIntl = (node: React.ReactNode) => (
  <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
    {node}
  </NextIntlClientProvider>
);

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
  document.body.replaceChildren();
});

async function sheet(side?: 'start' | 'end' | 'left' | 'right') {
  await act(async () =>
    root.render(
      withIntl(
        <Sheet open>
          <SheetContent side={side}>
            <SheetTitle>Guide</SheetTitle>
          </SheetContent>
        </Sheet>,
      ),
    ),
  );
  return document.querySelector<HTMLElement>('[data-slot="sheet-content"]')!;
}

describe('a sheet’s side follows the reading direction (RTL)', () => {
  it('opens at the end by default: the right in English, mirrored in a right-to-left page', async () => {
    const content = await sheet();
    // data-side stays physical, so a caller's data-[side=right]: widths still apply.
    expect(content.dataset.side).toBe('right');
    expect(content.dataset.logical).toBe('end');
    expect(content.className).toContain('rtl:data-[logical=end]:left-0');
    expect(content.className).toContain('rtl:data-[logical=end]:data-open:slide-in-from-left-10');
  });

  it('opens at the start as the left in English, and keeps left and right physical', async () => {
    const start = await sheet('start');
    expect([start.dataset.side, start.dataset.logical]).toEqual(['left', 'start']);
    const right = await sheet('right');
    expect([right.dataset.side, right.dataset.logical]).toEqual(['right', undefined]);
  });
});

describe('a sheet kept mounted', () => {
  it('holds its content, hidden, while closed, and shows the same content when opened', async () => {
    const effects: string[] = [];
    function Reads() {
      useEffect(() => {
        effects.push('mounted');
        return () => {
          effects.push('unmounted');
        };
      }, []);
      return <p data-testid="kept">Kept</p>;
    }
    const render = (open: boolean) =>
      act(async () =>
        root.render(
          withIntl(
            <Sheet open={open}>
              <SheetContent keepMounted>
                <SheetTitle>Guide</SheetTitle>
                <Reads />
              </SheetContent>
            </Sheet>,
          ),
        ),
      );
    await render(false);
    const kept = document.querySelector('[data-testid="kept"]')!;
    expect(kept).not.toBeNull();
    expect(kept.closest('[data-slot="sheet-content"]')!.hasAttribute('hidden')).toBe(true);

    await render(true);
    expect(document.querySelector('[data-testid="kept"]')).toBe(kept);
    expect(kept.closest('[data-slot="sheet-content"]')!.hasAttribute('hidden')).toBe(false);
    expect(effects).toEqual(['mounted']);
  });
});
