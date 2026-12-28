// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { FirstResultsLine } from './first-results-line';
import type { FirstResults } from '@/lib/first-results';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profound = { id: 'c1', name: 'Profound', promptIds: ['p1', 'p2'] };
const peec = { id: 'c2', name: 'Peec', promptIds: ['p2'] };

const results: FirstResults = {
  answers: 40,
  due: { prompts: 10, platforms: 4, answers: 40 },
  answersWithBrand: 17,
  leaders: {},
  rivals: [profound, peec],
  topRival: profound,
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
          rivalId={null}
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
  it('says how many are in while some are still due', () => {
    show({
      results: {
        ...results,
        due: { prompts: 1250, platforms: 3, answers: 3750 },
        answers: 2548,
        answersWithBrand: 1712,
      },
    });
    expect(host.textContent).toContain(
      "1,250 prompts × 3 platforms = 3,750 answers. 2,548 are in so far, and you're in 1,712 of those.",
    );
  });

  it('gives only the total when prompts ask different platforms', () => {
    show({ results: { ...results, due: { prompts: 10, platforms: null, answers: 40 } } });
    expect(host.textContent).toContain("10 prompts, 40 answers in all. You're in 17 of them.");
  });

  it('says how many answers name the brand and who is ahead, and shows those prompts', () => {
    const { onShow } = show();
    expect(host.textContent).toContain(
      "10 prompts × 4 platforms = 40 answers. You're in 17 of them.",
    );
    expect(host.textContent).toContain('Profound is ahead of you on 2 prompts.');
    const button = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Show these 2 prompts',
    )!;
    act(() => button.click());
    expect(onShow).toHaveBeenCalledWith(profound);
  });

  it('offers Show all while those prompts are shown', () => {
    const { onShowAll } = show({ rivalId: 'c1' });
    expect(host.textContent).toContain('Showing the 2 prompts Profound leads.');
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Show all')!;
    act(() => button.click());
    expect(onShowAll).toHaveBeenCalled();
  });

  it('follows the competitor picked in the filter', () => {
    show({ rivalId: 'c2' });
    expect(host.textContent).toContain('Showing the 1 prompt Peec leads.');
  });

  it('says only the count when no competitor is ahead', () => {
    show({ results: { ...results, rivals: [], topRival: null } });
    expect(host.textContent).not.toContain('is ahead of you on');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(
      'Show all',
    );
  });
});
