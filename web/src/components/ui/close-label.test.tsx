import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import tr from '../../../messages/tr.json';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Sheet, SheetContent, SheetTitle } from './sheet';

/**
 * The close button of every Dialog and Sheet is an icon: its name for a
 * screen reader is the hidden text beside it, which follows the person's
 * language like the rest of the screen.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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

const closeName = (slot: string) =>
  document.body.querySelector(`[data-slot="${slot}"] .sr-only`)?.textContent;

function renderIn(locale: string, messages: object, ui: React.ReactNode) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        {ui}
      </NextIntlClientProvider>,
    ),
  );
}

const dialog = (
  <Dialog open>
    <DialogContent>
      <DialogTitle>Title</DialogTitle>
    </DialogContent>
  </Dialog>
);

const sheet = (
  <Sheet open>
    <SheetContent>
      <SheetTitle>Title</SheetTitle>
    </SheetContent>
  </Sheet>
);

describe('the close button of a Dialog and a Sheet', () => {
  it('is named in the screen language', () => {
    renderIn('tr', tr, dialog);
    expect(closeName('dialog-close')).toBe('Kapat');
    renderIn('tr', tr, sheet);
    expect(closeName('sheet-close')).toBe('Kapat');
  });

  it('is named Close in English', () => {
    renderIn('en', en, dialog);
    expect(closeName('dialog-close')).toBe('Close');
    renderIn('en', en, sheet);
    expect(closeName('sheet-close')).toBe('Close');
  });
});
