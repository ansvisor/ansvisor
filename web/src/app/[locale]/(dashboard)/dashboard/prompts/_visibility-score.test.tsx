import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import { VisibilityScore } from './_visibility-score';

/** A prompt's Visibility score, and the card that says what it is made of. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const VIS = {
  runs: 6,
  score: 39.9,
  mentionAnswers: 3,
  citationAnswers: 2,
  positionFactor: 7 / 9,
  totalMentions: 6,
  totalCitations: 2,
} as PromptVisibilitySummary;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

async function open(vis: PromptVisibilitySummary, avgPosition: number | null) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <VisibilityScore vis={vis} avgPosition={avgPosition} rangeLabel="last 24 hours" />
      </NextIntlClientProvider>,
    ),
  );
  const trigger = document.querySelector<HTMLElement>('[data-slot="visibility-score"]')!;
  await act(async () => trigger.click());
  return document.querySelector('[data-slot="popover-content"]')!;
}
const part = (card: Element, key: string) =>
  card.querySelector(`[data-score-part="${key}"]`)!.textContent;

describe('VisibilityScore', () => {
  it('says what the score is made of', async () => {
    const card = await open(VIS, 5 / 3);
    expect(card.textContent).toContain('6 answers · last 24 hours');
    expect(part(card, 'mention')).toBe('Mentions30 / 60Your name is in 3 of 6 answers.');
    expect(part(card, 'citation')).toBe(
      'Citations8.4 / 25Your site is a source in 2 of 6 answers.',
    );
    expect(part(card, 'position')).toContain('1.5 / 15You’re #1.7 on average');
    expect(part(card, 'position')).toContain('counts for little');
    expect(card.querySelector('[data-score-gap]')!.textContent).toBe(
      'Most points to gain: the 3 answers that don’t name you.',
    );
  });

  it('is plain about a prompt no answer names you for', async () => {
    const card = await open(
      { ...VIS, score: 0, mentionAnswers: 0, citationAnswers: 0, positionFactor: null },
      null,
    );
    expect(part(card, 'position')).toBe('Positions0 / 15No answer names you yet.');
    expect(card.querySelector('[data-score-gap="mention"]')).not.toBeNull();
  });
});
