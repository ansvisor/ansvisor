import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';
import type { AnswerFormsData, FormRow } from '@/lib/answer-forms';

vi.mock('@/lib/visibility-reads', () => ({
  getMentionsAnswerForms: vi.fn(),
  getMentionsAnswerPlace: vi.fn(),
}));
const opened = vi.fn();
vi.mock('../insights/_answers-tab', () => ({
  FullAnswerDialog: ({ resultId }: { resultId: string | null }) => {
    opened(resultId);
    return null;
  },
}));

import { AnswerFormsView } from './_answer-forms';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (key: string, name: string | null, over: Partial<FormRow> = {}): FormRow => ({
  key,
  name,
  named: 100,
  read: 100,
  known: 100,
  counts: { list: 70, text: 50, table: 0 },
  ...over,
});
const forms: AnswerFormsData = {
  countedFrom: null,
  platforms: [
    row('chatgpt-web', null),
    row('gemini-web', null, { known: 10 }),
    row('claude', null, { read: 9, known: 8 }),
  ],
  brands: [row('', null), ...Array.from({ length: 7 }, (_, i) => row(`c${i}`, `Rival ${i}`))],
  gapsTotal: 21,
  gaps: [
    { promptId: 'p1', text: 'Best beans?', names: ['Rival 1'], resultId: 'r1', platform: 'claude' },
  ],
};

let container: HTMLDivElement;
let root: Root;
const render = (value: AnswerFormsData | null | undefined, failed = false) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AnswerFormsView forms={value} failed={failed} brand="Acme" views={<i>views</i>} />
      </NextIntlClientProvider>,
    ),
  );
const line = (key: string) => container.querySelector(`[data-form-row="${key}"]`)!;
const button = (text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === text)!;

beforeEach(() => {
  opened.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AnswerFormsView', () => {
  it('shows each form’s share, by platform and beside competitors', () => {
    render(forms);
    expect(line('chatgpt-web').textContent).toBe('ChatGPT70%50%0%');
    expect(line('own').textContent).toBe('Acme70%50%0%');
    expect(line('c5')).toBeNull();
    act(() => button('Show all').click());
    expect(line('c6').textContent).toContain('Rival 6');
    expect(unnamedControls(container)).toEqual([]);
    expect(prohibitedLabels(container)).toEqual([]);
  });

  it('says a platform’s format is unknown, and marks a low sample', () => {
    render(forms);
    expect(line('gemini-web').textContent).toContain('Format unknown');
    expect(line('gemini-web').textContent).not.toContain('%');
    expect(line('claude').textContent).toContain('Low sample · 8 responses');
  });

  it('lists the prompts that show a competitor and never you, and opens an answer', () => {
    render(forms);
    expect(container.textContent).toContain(
      '21 prompts show a competitor in a list or table, and never you',
    );
    expect(container.textContent).not.toContain('Best beans?');
    act(() => button('Show').click());
    expect(container.textContent).toContain('Best beans?');
    expect(container.textContent).toContain('Rival 1');
    expect(container.textContent).toContain('The first # is shown.'.replace('#', '1'));
    act(() => button('Open').click());
    expect(opened).toHaveBeenLastCalledWith('r1');
  });

  it('keeps the card and its switch while it reads, and when there is nothing', () => {
    render(undefined);
    expect(container.textContent).toContain('views');
    render(null);
    expect(container.textContent).toContain('from your next tracking run on');
    render(null, true);
    expect(container.textContent).toContain("couldn't be loaded");
    render({ ...forms, countedFrom: '2026-12-28' });
    expect(container.textContent).toContain('Counted since Dec 28');
  });
});
