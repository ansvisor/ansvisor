import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Button } from '@/components/ui/button';
import { HeaderIconAction } from './header-icon-action';

/**
 * A page header's secondary action as an icon (the redesign's header): named
 * in a tooltip on hover or focus, never shown otherwise, and to screen
 * readers by its aria-label. A disabled one says why, in the tooltip and as
 * its description, and the keyboard reaches the reason.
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
const wrapper = () => container.querySelector<HTMLElement>('[data-slot="header-icon-action"]')!;
const tip = () => document.querySelector('[data-slot="tooltip-content"]');
const description = (el: Element) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ')
    .trim();

async function hover(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
    el.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
}

describe('HeaderIconAction', () => {
  it('names the icon on hover only, and keeps its aria-label', async () => {
    act(() =>
      root.render(
        <HeaderIconAction label="Export CSV">
          <Button size="icon" aria-label="Export CSV">
            ↓
          </Button>
        </HeaderIconAction>,
      ),
    );
    expect(button().getAttribute('aria-label')).toBe('Export CSV');
    // Never pinned open.
    expect(tip()).toBeNull();
    // No reason: no tab stop of its own, no description.
    expect(wrapper().hasAttribute('tabindex')).toBe(false);
    expect(button().hasAttribute('aria-describedby')).toBe(false);

    // The pointer enters the span around the button.
    await hover(wrapper());
    expect(tip()?.textContent).toBe('Export CSV');
  });

  it('says why a disabled icon is disabled: in the tooltip, on focus, and as its description', async () => {
    act(() =>
      root.render(
        <HeaderIconAction label="Export CSV" reason="Choose a start or end date first.">
          <Button size="icon" aria-label="Export CSV" disabled>
            ↓
          </Button>
        </HeaderIconAction>,
      ),
    );
    expect(button().disabled).toBe(true);
    expect(description(button())).toBe('Choose a start or end date first.');
    // A disabled button takes no focus: the span around it does.
    expect(wrapper().tabIndex).toBe(0);

    await act(async () => {
      wrapper().focus();
      await new Promise((resolve) => setTimeout(resolve, 250));
    });
    expect(tip()?.textContent).toBe('Export CSVChoose a start or end date first.');
  });
});

describe('HeaderIconAction with a hint', () => {
  it('says a little more under the name, and to screen readers, without a tab stop of its own', async () => {
    act(() =>
      root.render(
        <HeaderIconAction label="Ask Chat to make one" hint="Opens Chat with this filled in.">
          <Button size="icon" aria-label="Ask Chat to make one">
            ✦
          </Button>
        </HeaderIconAction>,
      ),
    );
    expect(button().disabled).toBe(false);
    expect(description(button())).toBe('Opens Chat with this filled in.');
    // The button itself takes the focus: the span around it doesn't.
    expect(wrapper().hasAttribute('tabindex')).toBe(false);
    expect(wrapper().hasAttribute('data-reason')).toBe(false);
    expect(tip()).toBeNull();

    await hover(wrapper());
    expect(tip()?.textContent).toBe('Ask Chat to make oneOpens Chat with this filled in.');
  });
});
