import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { ThisMonthWorkResult } from '@/lib/actions/insights-this-month';
import type { ThisMonthWork } from '@/lib/insights-this-month';
import { ThisMonthCard } from './_this-month-card';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/lib/actions/insights-this-month', () => ({ getThisMonthWork: vi.fn() }));

const NOW = new Date(2026, 11, 18, 12, 0);

const work = (over: Partial<ThisMonthWork> = {}): ThisMonthWork => ({
  completed: 37,
  byAgents: 12,
  withYou: 25,
  withAgentHelp: 9,
  savedMinutes: 22 * 60,
  movedUp: {
    count: 14,
    platforms: [
      { platform: 'chatgpt', count: 9 },
      { platform: 'perplexity', count: 5 },
    ],
  },
  recent: [
    {
      id: 'a',
      actionNo: 1201,
      brandNo: 4,
      kind: 'prompt_improve',
      category: 'growth',
      payload: {},
      completedAt: new Date(2026, 11, 16, 12, 0).toISOString(),
      credit: 'agent',
      result: { kind: 'rank', platform: 'chatgpt', before: 6, after: 3 },
    },
    {
      id: 'b',
      actionNo: 1202,
      brandNo: 5,
      kind: 'prompt_improve',
      category: 'recover',
      payload: {},
      completedAt: new Date(2026, 11, 13, 12, 0).toISOString(),
      credit: 'you',
      result: { kind: 'citations', before: 0, after: 4 },
    },
    {
      id: 'c',
      actionNo: 1203,
      brandNo: 6,
      kind: 'prompt_improve',
      category: 'fix',
      payload: {},
      completedAt: new Date(2026, 11, 17, 12, 0).toISOString(),
      credit: 'you',
      result: { kind: 'measuring' },
    },
  ],
  measured: [],
  open: 15,
  capped: false,
  ...over,
});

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

async function render(read: () => Promise<ThisMonthWorkResult>) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ThisMonthCard brandId="b1" now={NOW} read={read as never} />
      </NextIntlClientProvider>,
    );
  });
}

describe('ThisMonthCard', () => {
  it('holds its space with a skeleton while it reads', async () => {
    await render(() => new Promise(() => {}));
    const card = container.querySelector('[data-testid="this-month-card"]');
    expect(card).not.toBeNull();
    expect(card!.className).toContain('min-h-');
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(container.textContent).toContain('December');
  });

  it('reads the month so far for the brand', async () => {
    const read = vi.fn(() => new Promise<ThisMonthWorkResult>(() => {}));
    await render(read);
    expect(read).toHaveBeenCalledWith('b1', {
      from: new Date(2026, 11, 1).toISOString(),
      to: NOW.toISOString(),
    });
  });

  it('shows the ring, the tiles, the feed and the open tasks', async () => {
    await render(async () => ({ ok: true, work: work() }));
    const text = container.textContent ?? '';
    expect(text).toContain('Ansvisor this month for you');
    expect(text).toContain('37');
    expect(text).toContain('tasks done');
    expect(text).toContain('12 done by agents');
    expect(text).toContain('25 with your approval');
    expect(text).toContain('~22 h');
    expect(text).toContain('of your time saved · estimated');
    expect(text).toContain('14');
    expect(text).toContain('prompts moved up');
    expect(text).toContain('#6');
    expect(text).toContain('#3');
    expect(text).toContain('ChatGPT');
    expect(text).toContain('4 citations');
    expect(text).toContain('Measuring');
    expect(text).toContain('15 open tasks waiting for you');
    const link = container.querySelector('a[href="/dashboard/action-center"]');
    expect(link?.textContent).toContain('Action Center');
    // Both arcs show, and the estimate explains itself behind an (i).
    expect(container.querySelector('[data-arc="agents"]')).not.toBeNull();
    expect(container.querySelector('[data-arc="you"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="How time saved is estimated"]')).not.toBeNull();
    expect(container.querySelectorAll('ul[aria-label="Last completed tasks"] > li')).toHaveLength(
      3,
    );
    expect(container.querySelectorAll('[role="img"][aria-label^="ChatGPT"]')).toHaveLength(1);
  });

  it('says so when nothing is done yet, without claiming time saved', async () => {
    await render(async () => ({
      ok: true,
      work: work({
        completed: 0,
        byAgents: 0,
        withYou: 0,
        withAgentHelp: 0,
        savedMinutes: null,
        movedUp: null,
        recent: [],
        measured: [],
        open: 0,
      }),
    }));
    const text = container.textContent ?? '';
    expect(text).toContain('No tasks completed yet this month.');
    expect(text).toContain('No open tasks waiting for you');
    expect(text).not.toMatch(/~\d+ (h|min)\b/);
    expect(text).toContain('—of your time saved');
    expect(container.querySelector('[data-arc]')).toBeNull();
  });

  it('shows a retry in place on a failed read, and reads again', async () => {
    const read = vi
      .fn<() => Promise<ThisMonthWorkResult>>()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, work: work() });
    await render(read);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn't load this month's work",
    );
    const retry = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Retry'),
    );
    await act(async () => retry!.click());
    expect(read).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('37');
  });
});
