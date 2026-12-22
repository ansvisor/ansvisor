import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OnboardingFrame } from './onboarding-frame';

/**
 * Onboarding's shell: the step's card over the blurred dashboard, which is
 * drawn at the window's own size, so nothing of it is cut at the edges
 * (owner, 12 Dec 2026).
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

/** The card's classes at a width. */
function cardClasses(width: 'narrow' | 'medium' | 'wide') {
  act(() =>
    root.render(
      <OnboardingFrame preview={null} width={width}>
        <div>Step</div>
      </OnboardingFrame>,
    ),
  );
  return container.querySelector('[data-slot="onboarding-card"]')!.className.split(' ');
}

describe('OnboardingFrame', () => {
  it('blurs the preview at the window’s size, never scaled past its edges', () => {
    act(() =>
      root.render(
        <OnboardingFrame preview={<div data-preview />} width="wide">
          <p>Step</p>
        </OnboardingFrame>,
      ),
    );
    const wrapper = container.querySelector('[data-preview]')?.parentElement;
    const wrapperClasses = (wrapper?.getAttribute('class') ?? '').split(/\s+/);
    expect(wrapperClasses).toEqual(expect.arrayContaining(['h-full', 'w-full', 'blur-[3px]']));
    expect(wrapperClasses.some((c) => /^-?scale-|^-inset-/.test(c))).toBe(false);
    // The backdrop fills the window exactly, behind the veil.
    const backdrop = wrapper?.parentElement;
    expect(backdrop?.getAttribute('class')).toMatch(/(^|\s)fixed inset-0(\s|$)/);
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true');
    expect(backdrop?.querySelector('.bg-background\\/50')).not.toBeNull();
    expect(container.textContent).toContain('Step');
  });

  it("gives setup's wide card one height inside the screen, its step scrolling within", () => {
    const classes = cardClasses('wide');
    expect(classes).toContain('md:max-w-5xl');
    expect(classes).toContain('md:h-[min(46rem,calc(100svh-6rem))]');
    expect(classes).toContain('md:overflow-hidden');
    // A column, so the step fills the card and its bar sits on the bottom.
    expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-col']));
  });

  it('keeps the other widths to their content height', () => {
    for (const width of ['narrow', 'medium'] as const) {
      expect(cardClasses(width).some((c) => /(^|:)(min-)?h-/.test(c))).toBe(false);
    }
  });
});
