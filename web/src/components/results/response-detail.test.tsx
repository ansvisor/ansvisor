import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PromptResultWithText } from '@/lib/actions/tracking';
import messages from '../../../messages/en.json';
import { ResponseDetail } from './response-detail';

const answer = (response: string) =>
  ({
    id: 'r1',
    brandId: 'b1',
    platform: 'chatgpt',
    response,
    citations: [],
    searchQueries: [],
    competitorMentions: [],
  }) as unknown as PromptResultWithText;
const LONG = 'A long answer. '.repeat(120);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const render = (response: string, startUnfolded?: boolean) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ResponseDetail result={answer(response)} variant="compact" startUnfolded={startUnfolded} />
      </NextIntlClientProvider>,
    ),
  );
const button = () => container.querySelector<HTMLElement>('[data-action="answer.showFull"]');
const folded = () => container.querySelector('.max-h-72') !== null;

describe('a long answer in a row', () => {
  it('starts folded, and its button opens and folds it', async () => {
    await render(LONG);
    expect(folded()).toBe(true);
    expect(button()?.textContent).toBe('Show full response');
    await act(async () => button()!.click());
    expect(folded()).toBe(false);
    expect(button()?.textContent).toBe('Show less');
    await act(async () => button()!.click());
    expect(folded()).toBe(true);
  });

  it('is whole from the start when a link promised the full answer', async () => {
    await render(LONG, true);
    expect(folded()).toBe(false);
    expect(button()?.getAttribute('aria-expanded')).toBe('true');
  });

  it('has no button when it is short', async () => {
    await render('Short.');
    expect(button()).toBeNull();
  });
});
