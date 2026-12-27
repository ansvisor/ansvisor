import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { FirstListWelcome } from './_first-list';

/** The window right after setup in two steps, over the brand's first list. */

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
  window.history.replaceState(null, '', '/');
});

async function show(address: string, props: Partial<Parameters<typeof FirstListWelcome>[0]> = {}) {
  window.history.replaceState(null, '', address);
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FirstListWelcome
          brandId="b1"
          count={100}
          room={25}
          platforms={['ChatGPT', 'Gemini']}
          {...props}
        />
      </NextIntlClientProvider>,
    ),
  );
}
const welcome = () => document.querySelector('[data-slot="first-list-welcome"]');

describe('FirstListWelcome', () => {
  it('says what the list is, how many to pick and where they are asked, once', async () => {
    await show('/dashboard/prompts/suggestions?welcome=1');
    expect(welcome()?.textContent).toContain('Here are 100 questions your buyers ask AI');
    expect(welcome()?.textContent).toContain('Pick up to 25 to track.');
    expect(welcome()?.textContent).toContain('We ask ChatGPT and Gemini every day');

    const start = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Show me'),
    )!;
    await act(async () => start.click());
    expect(window.location.search).toBe('');
    expect(window.localStorage.getItem('ansvisor.guide.b1')).toBe('find');
  });

  it('names no limit where the plan has none', async () => {
    await show('/dashboard/prompts/suggestions?welcome=1', { room: null });
    expect(welcome()?.textContent).toContain('Pick the ones to track.');
  });

  it('stays away on any other visit', async () => {
    await show('/dashboard/prompts/suggestions');
    expect(welcome()).toBeNull();
  });
});
