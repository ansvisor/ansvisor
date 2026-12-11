import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { TrackingPlanPanel } from './tracking-plan-panel';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function render(props: Partial<Parameters<typeof TrackingPlanPanel>[0]> = {}) {
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <TrackingPlanPanel
          step={4}
          brand="Northwind Coffee"
          market="United States · EN"
          topics={5}
          prompts={12}
          promptCap={25}
          competitors={0}
          platforms={['chatgpt-web', 'gemini-web', 'google-aio']}
          {...props}
        />
      </NextIntlClientProvider>,
    ),
  );
  return { container, unmount: () => act(() => root.unmount()) };
}

const row = (container: HTMLElement, key: string) =>
  container.querySelector<HTMLElement>(`[data-row="${key}"]`)!;

describe('TrackingPlanPanel', () => {
  it('fills in as the steps are done and says what comes next', () => {
    const { container, unmount } = render();
    expect(row(container, 'brand').textContent).toBe('BrandNorthwind Coffee');
    expect(row(container, 'brand').dataset.done).toBe('true');
    expect(row(container, 'market').textContent).toBe('MarketUnited States · EN');
    expect(row(container, 'topics').textContent).toBe('Topics5');
    expect(row(container, 'prompts').textContent).toBe('Prompts12 of 25');
    expect(row(container, 'prompts').dataset.done).toBeUndefined();
    expect(row(container, 'competitors').textContent).toBe('CompetitorsNext');
    unmount();
  });

  it('names the platforms once each, and the answers a day they make', () => {
    const { container, unmount } = render({
      platforms: ['chatgpt-web', 'chatgpt-web', 'gemini-web', 'google-aio'],
    });
    const chips = [...container.querySelectorAll('[aria-label="AI platforms"] li')];
    expect(chips.map((li) => li.textContent)).toEqual(['ChatGPT', 'Gemini', 'Google AI Overviews']);
    expect(container.querySelector('[data-slot="answers-a-day"]')?.textContent).toBe(
      '12 prompts × 3 platforms: 36 answers a day.',
    );
    unmount();
  });

  it('before there are prompts, shows the plan’s room and when answers come', () => {
    const { container, unmount } = render({ step: 1, market: '', topics: 0, prompts: 0 });
    expect(container.querySelector('[data-slot="answers-a-day"]')).toBeNull();
    expect(row(container, 'brand').dataset.done).toBeUndefined();
    expect(row(container, 'market').textContent).toBe('MarketNext');
    expect(row(container, 'topics').textContent).toBe('Topics');
    expect(row(container, 'prompts').textContent).toBe('Promptsup to 25');
    expect(container.querySelector('[data-slot="first-answers"]')?.textContent).toBe(
      'First answers arrive within minutes of finishing.',
    );
    expect(container.textContent).toContain('Builds as you go');
    unmount();
  });

  it('turns the prompt count amber past the plan’s room (owner, 12 Dec 2026)', () => {
    const value = (container: HTMLElement) =>
      row(container, 'prompts').querySelector('span:last-child')!;
    const within = render({ prompts: 25 });
    expect(value(within.container).textContent).toBe('25 of 25');
    expect(value(within.container).className).not.toContain('amber');
    within.unmount();
    const over = render({ prompts: 27 });
    expect(value(over.container).textContent).toBe('27 of 25');
    expect(value(over.container).className).toContain('text-amber-700 dark:text-amber-400');
    over.unmount();
  });

  it('is ready on the last step, with the competitors picked', () => {
    const { container, unmount } = render({ step: 5, competitors: 4 });
    expect(container.textContent).toContain('Ready');
    expect(row(container, 'prompts').dataset.done).toBe('true');
    expect(row(container, 'competitors').textContent).toBe('Competitors4');
    expect(container.querySelector('[data-slot="answers-a-day"]')).toBeNull();
    expect(container.querySelector('[data-slot="first-answers"]')).not.toBeNull();
    unmount();
  });
});
