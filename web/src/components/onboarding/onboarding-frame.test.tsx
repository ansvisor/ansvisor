import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { OnboardingFrame } from './onboarding-frame';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** The card's classes at a width. */
function cardClasses(width: 'narrow' | 'medium' | 'wide') {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      <OnboardingFrame preview={null} width={width}>
        <div>Step</div>
      </OnboardingFrame>,
    ),
  );
  const classes = container.querySelector('[data-slot="onboarding-card"]')!.className.split(' ');
  act(() => root.unmount());
  return classes;
}

describe('OnboardingFrame', () => {
  it("gives setup's wide card the Topics step's height, inside the screen, as a column", () => {
    const classes = cardClasses('wide');
    expect(classes).toContain('md:max-w-5xl');
    expect(classes).toContain('md:min-h-[min(46rem,calc(100svh-6rem))]');
    // A column, so a shorter step grows to the card and its footer sits on the bottom.
    expect(classes).toEqual(expect.arrayContaining(['flex', 'flex-col']));
  });

  it('keeps the other widths to their content height', () => {
    for (const width of ['narrow', 'medium'] as const) {
      expect(cardClasses(width).some((c) => c.includes('min-h-'))).toBe(false);
    }
  });
});
