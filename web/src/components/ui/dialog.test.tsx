import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Dialog, DialogContent, DialogEyebrow, DialogTitle } from './dialog';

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
  document.body.replaceChildren();
});

async function dialog(important?: boolean) {
  await act(async () =>
    root.render(
      <Dialog open>
        <DialogContent important={important}>
          <DialogEyebrow>Goes live</DialogEyebrow>
          <DialogTitle>Mark published</DialogTitle>
        </DialogContent>
      </Dialog>,
    ),
  );
  return document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!;
}

describe('dialogs share one pattern (mockup idea 13)', () => {
  it('an everyday dialog has no glow', async () => {
    const content = await dialog();
    expect(content.dataset.important).toBeUndefined();
    expect(content.querySelector('[data-slot="dialog-glow"]')).toBeNull();
  });

  it('an important decision has no corner light either (owner, 5 Dec 2026)', async () => {
    const content = await dialog(true);
    expect(content.dataset.important).toBe('true');
    expect(content.querySelector('[data-slot="dialog-glow"]')).toBeNull();
  });

  it('the eyebrow is a gold dot and its words in the readable gold', async () => {
    await dialog(true);
    const eyebrow = document.querySelector<HTMLElement>('[data-slot="dialog-eyebrow"]')!;
    expect(eyebrow.textContent).toBe('Goes live');
    expect(eyebrow.className).toContain('text-gold-foreground');
    expect(eyebrow.querySelector('.bg-gold')).not.toBeNull();
  });
});
