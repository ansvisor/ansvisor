import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { SetupSteps } from './setup-steps';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('SetupSteps', () => {
  it('names the step, what comes next, and fills the line up to it', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <SetupSteps current={3} steps={['brand', 'topics', 'prompts', 'competitors', 'plan']} />
        </NextIntlClientProvider>,
      ),
    );
    const list = container.querySelector('[data-slot="setup-steps"]')!;
    expect(list.getAttribute('aria-label')).toBe('Step 3 of 5');
    const steps = [...list.querySelectorAll('li')];
    expect(container.querySelector('[data-slot="setup-step-line"]')!.textContent).toBe(
      'PromptsStep 3 of 5 · next: Competitors',
    );
    // Every step keeps its name for screen readers.
    expect(steps.map((li) => li.textContent)).toEqual([
      'Brand',
      'Topics',
      'Prompts',
      'Competitors',
      'Plan',
    ]);
    expect(steps.map((li) => li.getAttribute('aria-current'))).toEqual([
      null,
      null,
      'step',
      null,
      null,
    ]);
    expect(steps.map((li) => li.className.includes('bg-amber-500'))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    act(() => root.unmount());
  });

  it('says the last step is the last', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <SetupSteps current={2} steps={['brand', 'competitors']} />
        </NextIntlClientProvider>,
      ),
    );
    expect(container.querySelector('[data-slot="setup-step-line"]')!.textContent).toBe(
      'CompetitorsStep 2 of 2 · last step',
    );
    act(() => root.unmount());
  });
});
