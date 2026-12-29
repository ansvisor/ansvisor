// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { FirstResultsLine } from './first-results-line';
import { setFormatLocale } from '@/lib/format';
import type { RangeAnswers } from '@/lib/first-results';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profound = { id: 'c1', name: 'Profound', promptIds: ['p1', 'p2'] };
const peec = { id: 'c2', name: 'Peec', promptIds: ['p2'] };

const results: RangeAnswers = {
  prompts: 10,
  platforms: 4,
  answers: 280,
  answersWithBrand: 117,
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
          period={7}
          rivals={[profound, peec]}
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
  it('counts every day of the dates, named as their button is', () => {
    show({
      results: { prompts: 1250, platforms: 3, answers: 26_250, answersWithBrand: 6_671 },
    });
    expect(host.textContent).toContain(
      "1,250 prompts × 3 platforms × 7d = 26,250 answers. You're in 6,671 of them.",
    );
    show({
      period: '24h',
      results: { prompts: 1250, platforms: 3, answers: 3_750, answersWithBrand: 953 },
    });
    expect(host.textContent).toContain('1,250 prompts × 3 platforms × 24h = 3,750 answers.');
  });

  it('drops the equals sign when some of those answers aren’t there', () => {
    show({ results: { prompts: 1250, platforms: 3, answers: 6_299, answersWithBrand: 1_600 } });
    expect(host.textContent).toContain('1,250 prompts × 3 platforms × 7d: 6,299 answers.');
  });

  it('shortens the numbers from a million on', () => {
    show({
      period: 30,
      results: {
        prompts: 1_200_000,
        platforms: 3,
        answers: 108_000_000,
        answersWithBrand: 1_000_000,
      },
    });
    expect(host.textContent).toContain(
      "1.2M prompts × 3 platforms × 30d = 108M answers. You're in 1M of them.",
    );
  });

  it('writes a million as 1,2m in Turkish', () => {
    setFormatLocale('tr');
    try {
      show({
        period: '24h',
        results: {
          prompts: 1_200_000,
          platforms: 3,
          answers: 3_600_000,
          answersWithBrand: 1_000_000,
        },
      });
    } finally {
      setFormatLocale('en');
    }
    expect(host.textContent).toContain(
      "1,2m prompts × 3 platforms × 24h = 3,6m answers. You're in 1m of them.",
    );
  });

  it('gives only the total when there are more answers than one a day', () => {
    show({
      period: '24h',
      results: { prompts: 1250, platforms: 3, answers: 4_100, answersWithBrand: 900 },
    });
    expect(host.textContent).toContain('1,250 prompts, 4,100 answers in all.');
  });

  it('gives only the total when prompts ask different platforms', () => {
    show({ results: { ...results, platforms: null } });
    expect(host.textContent).toContain("10 prompts, 280 answers in all. You're in 117 of them.");
  });

  it('says how many answers name the brand and who is ahead, and shows those prompts', () => {
    const { onShow } = show();
    expect(host.textContent).toContain(
      "10 prompts × 4 platforms × 7d = 280 answers. You're in 117 of them.",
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
    show({ rivals: [] });
    expect(host.textContent).not.toContain('is ahead of you on');
    expect([...host.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(
      'Show all',
    );
  });
});
