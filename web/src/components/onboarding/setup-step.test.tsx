import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { SetupField, SetupStep } from './setup-step';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    ),
  );
  return { container, unmount: () => act(() => root.unmount()) };
}

describe('SetupStep', () => {
  it('scrolls the step inside the card, its bar under it: Back, the count, the button', () => {
    const onBack = vi.fn();
    const { container, unmount } = mount(
      <SetupStep
        onBack={onBack}
        summary="6 of 10 topics selected"
        action={<button>Continue</button>}
      >
        <p>Topics</p>
      </SetupStep>,
    );
    const step = container.querySelector('[data-slot="setup-step"]')!;
    const [body, bar] = [...step.children];
    expect(body.getAttribute('data-slot')).toBe('setup-body');
    expect(body.className).toContain('md:overflow-y-auto');
    expect(bar.getAttribute('data-slot')).toBe('setup-footer');
    // Below md the page scrolls, and the bar sticks to the screen's bottom.
    expect(bar.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'bottom-0']));
    expect([...bar.children].map((el) => el.textContent)).toEqual([
      'Back',
      '6 of 10 topics selected',
      'Continue',
    ]);
    act(() => bar.querySelector('button')!.click());
    expect(onBack).toHaveBeenCalledOnce();
    unmount();
  });

  it('has no Back on the first step', () => {
    const { container, unmount } = mount(
      <SetupStep action={<button>Continue</button>}>
        <p>Brand</p>
      </SetupStep>,
    );
    const bar = container.querySelector('[data-slot="setup-footer"]')!;
    expect([...bar.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Continue']);
    unmount();
  });
});

describe('SetupField', () => {
  it('numbers the field, says "Start here" on the current one and ticks a done one', () => {
    const { container, unmount } = mount(
      <>
        <SetupField number={1} htmlFor="a" label="Brand name" state="done">
          <input id="a" />
        </SetupField>
        <SetupField number={2} htmlFor="b" label="Website" state="current">
          <input id="b" />
        </SetupField>
        <SetupField number={3} htmlFor="c" label="Describe your brand" state="todo">
          <input id="c" />
        </SetupField>
      </>,
    );
    const labels = [...container.querySelectorAll('label')];
    expect(labels.map((l) => l.textContent)).toEqual([
      'Brand name',
      '2WebsiteStart here',
      '3Describe your brand',
    ]);
    expect(labels[0].querySelector('svg')).not.toBeNull();
    expect(labels.map((l) => l.htmlFor)).toEqual(['a', 'b', 'c']);
    unmount();
  });
});
