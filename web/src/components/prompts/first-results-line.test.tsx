// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { FirstResultsLine } from './first-results-line';
import type { FirstResults } from '@/lib/first-results';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const results: FirstResults = {
  answers: 40,
  answersWithBrand: 17,
  leaders: {},
  topRival: { name: 'Profound', promptIds: ['p1', 'p2'] },
};

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (props: Partial<Parameters<typeof FirstResultsLine>[0]> = {}) => {
  const onShow = vi.fn();
  const onShowAll = vi.fn();
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <FirstResultsLine
          results={results}
          showing={false}
          onShow={onShow}
          onShowAll={onShowAll}
          {...props}
        />
      </NextIntlClientProvider>,
    ),
  );
  return { onShow, onShowAll };
};

describe('FirstResultsLine', () => {
  it('says how many answers name the brand and who is ahead, and shows those prompts', () => {
    const { onShow } = show();
    expect(host.textContent).toContain("Your first results are in: you're in 17 of 40 answers.");
    expect(host.textContent).toContain('Profound is ahead of you on 2 prompts.');
    const button = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show these 2 prompts',
    )!;
    act(() => button.click());
    expect(onShow).toHaveBeenCalledWith(['p1', 'p2']);
  });

  it('offers Show all while those prompts are shown', () => {
    const { onShowAll } = show({ showing: true });
    expect(host.textContent).toContain('Showing the 2 prompts Profound leads.');
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Show all')!;
    act(() => button.click());
    expect(onShowAll).toHaveBeenCalled();
  });

  it('says only the count when no competitor is ahead', () => {
    show({ results: { ...results, topRival: null } });
    expect(host.textContent).not.toContain('is ahead of you on');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(
      'Show all',
    );
  });
});
