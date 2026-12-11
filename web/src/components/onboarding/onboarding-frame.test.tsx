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
});
