import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { AnswerFilter } from './answer-filter';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const onChange = vi.fn();
const render = (value: string) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AnswerFilter
          groups={[
            {
              key: 'place',
              label: 'Where',
              value,
              options: [
                { value: 'beginning', label: 'At the beginning' },
                { value: 'end', label: 'At the end' },
              ],
              onChange,
            },
          ]}
        />
      </NextIntlClientProvider>,
    ),
  );
const trigger = () => container.querySelector<HTMLElement>('[data-slot="answer-filter"]')!;
const choice = (text: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;

beforeEach(() => {
  onChange.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AnswerFilter', () => {
  it('names its choice on the button, and picks another', async () => {
    render('');
    expect(trigger().textContent).toBe('In the answer:All');
    await act(async () => trigger().click());
    act(() => choice('At the end').click());
    expect(onChange).toHaveBeenCalledWith('end');
  });

  it('takes a choice back when picked again, or cleared', async () => {
    render('end');
    expect(trigger().textContent).toBe('In the answer:At the end');
    await act(async () => trigger().click());
    expect(choice('At the end').getAttribute('aria-pressed')).toBe('true');
    act(() => choice('At the end').click());
    act(() => choice('Clear').click());
    expect(onChange.mock.calls).toEqual([[''], ['']]);
  });
});
