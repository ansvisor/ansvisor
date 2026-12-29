// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { MentionTrendDay } from '@/lib/mentions-overview';
import { MentionTrendChart } from './_trend-chart';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 600 });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});

afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  vi.unstubAllGlobals();
});

const day = (date: string, rate: number | null) =>
  ({
    day: date,
    rate,
    net: rate,
    occurrences: 0,
    responses: 0,
    mentions: 0,
  }) as unknown as MentionTrendDay;

const dots = async (days: MentionTrendDay[]) => {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <MentionTrendChart days={days} metric="rate" />
      </NextIntlClientProvider>,
    ),
  );
  return box.querySelectorAll('.recharts-area-dots circle, circle.recharts-area-dot').length;
};

describe('MentionTrendChart', () => {
  it('shows a brand’s first day as a point, and a line once there are two', async () => {
    expect(
      await dots([day('2026-12-27', null), day('2026-12-28', 91), day('2026-12-29', null)]),
    ).toBe(1);
    expect(await dots([day('2026-12-28', 91), day('2026-12-29', 88)])).toBe(0);
  });
});
