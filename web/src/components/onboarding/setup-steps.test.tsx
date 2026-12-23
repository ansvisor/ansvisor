import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { SetupSteps } from './setup-steps';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe('SetupSteps', () => {
  it('names every step, ticks the done ones and marks the current one', () => {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages}>
          <SetupSteps current={3} steps={['brand', 'market', 'topics', 'prompts', 'competitors']} />
        </NextIntlClientProvider>,
      ),
    );
    const list = container.querySelector('[data-slot="setup-steps"]')!;
    expect(list.getAttribute('aria-label')).toBe('Step 3 of 5');
    const steps = [...list.querySelectorAll('li')];
    expect(steps.map((li) => li.textContent)).toEqual([
      'Brand',
      'Market',
      '3Topics',
      '4Prompts',
      '5Competitors',
    ]);
    expect(steps.map((li) => li.getAttribute('aria-current'))).toEqual([
      null,
      null,
      'step',
      null,
      null,
    ]);
    // Done steps show a tick instead of their number.
    expect(steps[0].querySelector('svg')).not.toBeNull();
    // One boxed control; long names (zh, de…) truncate on one line, never wrap.
    expect(list.className).toContain('border');
    expect(list.className).toContain('bg-card');
    for (const li of steps) {
      expect(li.className).toContain('whitespace-nowrap');
      expect(li.lastElementChild!.className).toContain('truncate');
    }
    // The current segment is filled amber, with a dark-theme variant.
    expect(steps[2].className).toContain('bg-amber-50');
    expect(steps[2].className).toContain('dark:bg-amber-950/30');
    expect(steps[3].className).toContain('text-muted-foreground');
    act(() => root.unmount());
  });
});
