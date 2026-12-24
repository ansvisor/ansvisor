import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Button } from './button';
import { DisabledReason } from './disabled-reason';

/**
 * A disabled Button takes no pointer events, so its own title never shows
 * (UX-07). DisabledReason says why it is disabled: on hover and focus of a
 * span around it, and to screen readers as its description.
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
  document.body.replaceChildren();
});

const button = () => container.querySelector('button')!;
const wrapper = () =>
  container.querySelector<HTMLElement>('[data-slot="disabled-reason"][data-shown]');
const description = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
    .trim();

describe('DisabledReason', () => {
  it('adds no box, tab stop or description when there is no reason', () => {
    for (const reason of [undefined, null, false, '']) {
      act(() =>
        root.render(
          <DisabledReason reason={reason}>
            <Button>Retry</Button>
          </DisabledReason>,
        ),
      );
      expect(wrapper()).toBeNull();
      const span = container.querySelector<HTMLElement>('[data-slot="disabled-reason"]')!;
      expect(span.className).toBe('contents');
      expect(span.hasAttribute('tabindex')).toBe(false);
      expect(span.children).toHaveLength(1);
      expect(button().hasAttribute('aria-describedby')).toBe(false);
    }
  });

  it('keeps the same control while its reason comes and goes', () => {
    const view = (reason: string | null) => (
      <DisabledReason reason={reason}>
        <Button disabled={reason !== null}>Archive selected</Button>
      </DisabledReason>
    );
    act(() => root.render(view('Select chats first')));
    const before = button();
    act(() => root.render(view(null)));
    expect(button()).toBe(before);
    expect(before.disabled).toBe(false);
  });

  it('wraps a disabled control in a focusable span that names the reason', () => {
    act(() =>
      root.render(
        <DisabledReason reason="AI is used up until Dec 1">
          <Button disabled>Retry</Button>
        </DisabledReason>,
      ),
    );
    expect(wrapper()).not.toBeNull();
    expect(wrapper()!.tabIndex).toBe(0);
    expect(wrapper()!.contains(button())).toBe(true);
    expect(button().disabled).toBe(true);
    expect(description(button())).toBe('AI is used up until Dec 1');
    // The visible text stays the control's own; the reason is for screen readers.
    expect(wrapper()!.querySelector('.sr-only')!.textContent).toBe('AI is used up until Dec 1');
  });

  it('keeps a description the control already had', () => {
    act(() =>
      root.render(
        <>
          <p id="hint">Runs the agent again</p>
          <DisabledReason reason="Monthly limit reached">
            <Button disabled aria-describedby="hint">
              Retry
            </Button>
          </DisabledReason>
        </>,
      ),
    );
    expect(description(button())).toBe('Runs the agent again Monthly limit reached');
  });

  it('shows the reason as a tooltip when the span gets focus', async () => {
    act(() =>
      root.render(
        <DisabledReason reason="Monthly limit reached">
          <Button disabled>New</Button>
        </DisabledReason>,
      ),
    );
    await act(async () => {
      wrapper()!.focus();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe(
      'Monthly limit reached',
    );
  });
});
