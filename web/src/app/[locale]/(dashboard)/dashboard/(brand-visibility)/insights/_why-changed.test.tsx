import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { WhyChanged as WhyChangedData } from '@/lib/insights-drivers';
import { WhyChanged } from './_why-changed';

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

const data = (answers: { cur: number; prev: number }): WhyChangedData => ({
  status: 'lowSample',
  answers,
  samePrompts: true,
  gains: [],
  drops: [],
  newPrompts: { count: 50, firstAdded: null, lastAdded: null },
});

function render(why: WhyChangedData) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <WhyChanged data={why} onOpenBreakdown={() => {}} />
      </NextIntlClientProvider>,
    ),
  );
}

describe('Why it changed', () => {
  it('says a first measurement has nothing earlier to compare, not 50 prompts left out', () => {
    render(data({ cur: 50, prev: 0 }));
    expect(container.textContent).toContain('First measurement · no earlier period to compare');
    expect(container.textContent).not.toContain('Too few answers');
    expect(container.textContent).not.toContain('50 new prompts');
  });

  it('keeps the low-sample note and the new prompts once there were answers before', () => {
    render(data({ cur: 50, prev: 8 }));
    expect(container.textContent).toContain('Too few answers compared');
    expect(container.textContent).toContain('50 new prompts · own baseline, not counted');
    expect(container.textContent).not.toContain('First measurement');
  });

  it("wraps a long prompt's name instead of cutting it (owner, 24 Dec 2026)", () => {
    const prompt =
      'How can I check my website ranking in Google AI Overviews for specific queries?';
    render({
      ...data({ cur: 400, prev: 380 }),
      status: 'ok',
      drops: [
        {
          kind: 'prompt',
          id: 'p1',
          name: prompt,
          prev: 13.9,
          cur: 7.4,
          answers: { prev: 40, cur: 40 },
          impact: -0.4,
        },
      ],
    });
    const name = container.querySelector<HTMLElement>('[data-slot="why-changed-name"]')!;
    expect(name.textContent).toBe(prompt);
    expect(name.className).toContain('break-words');
    expect(name.className).not.toContain('truncate');
  });
});
