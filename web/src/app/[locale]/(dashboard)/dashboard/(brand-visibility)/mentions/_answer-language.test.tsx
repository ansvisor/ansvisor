import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { AnswerLabels } from '@/components/brand-visibility/answer-labels';
import { prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';
import type { AnswerLanguages } from '@/lib/answer-language';

vi.mock('@/lib/visibility-reads', () => ({ getMentionsAnswerLanguage: vi.fn() }));
vi.mock('../insights/_answers-tab', () => ({ AnswersTab: () => null }));

import { AnswerLanguageView } from './_answer-language';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const languages: AnswerLanguages = {
  countedFrom: null,
  read: 1240,
  other: 24,
  rows: [
    { platform: 'gemini-web', region: 'TR', read: 120, other: 22 },
    { platform: 'chatgpt-web', region: 'TR', read: 1120, other: 2 },
  ],
};
const onSee = vi.fn();
let container: HTMLDivElement;
let root: Root;
const render = (node: React.ReactNode) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    ),
  );
const view = (value: AnswerLanguages | null | undefined, failed = false) =>
  render(
    <AnswerLanguageView languages={value} failed={failed} views={<i>views</i>} onSee={onSee} />,
  );

beforeEach(() => {
  onSee.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AnswerLanguageView', () => {
  it('counts them, and lists only the platforms and markets worth a look', () => {
    view(languages);
    expect(container.textContent).toContain(
      '24 answers of 1,240 came in another language than the prompt.',
    );
    const rows = [...container.querySelectorAll('[data-language-row]')];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Gemini');
    expect(rows[0].textContent).toContain('22 of 120');
    expect(rows[0].textContent).toContain('18%');
    act(() => rows[0].querySelector('button')!.click());
    expect(onSee).toHaveBeenLastCalledWith({ platform: 'gemini-web', region: 'TR' });
    const all = [...container.querySelectorAll('button')].find((b) => b.textContent === 'See')!;
    act(() => all.click());
    expect(onSee).toHaveBeenLastCalledWith({});
    expect(unnamedControls(container)).toEqual([]);
    expect(prohibitedLabels(container)).toEqual([]);
  });

  it('says when there are none, while it reads, and when nothing was read', () => {
    view({ ...languages, other: 0, rows: [] });
    expect(container.textContent).toContain('No answer came in another language');
    view(undefined);
    expect(container.textContent).toContain('views');
    view({ ...languages, read: 0 });
    expect(container.textContent).toContain('from your next tracking run on');
    view(null, true);
    expect(container.textContent).toContain("couldn't be loaded");
  });

  it('labels a marked answer with its language', () => {
    render(<AnswerLabels place={null} language="en" />);
    expect(container.textContent).toBe('Answered in English');
    render(<AnswerLabels place={null} language={null} />);
    expect(container.textContent).toBe('');
  });
});
