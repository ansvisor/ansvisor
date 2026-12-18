import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { ActionsSummary as Summary } from '@/lib/action-center/summary';

/**
 * Actions › Summary (unified work, PR 5): the month's four counts, who did
 * the work, the measured gains only, and "Copy summary".
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/lib/actions/actions-summary', () => ({ getActionsSummary: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/actions/action-scorecard', () => ({ getActionScorecard: vi.fn(async () => []) }));

const { MonthSummary } = await import('./month-summary');

const NOW = new Date('2026-12-18T12:00:00Z');

const summary: Summary = {
  came: 42,
  accepted: 18,
  stuck: 3,
  work: {
    completed: 10,
    byAgents: 4,
    withYou: 6,
    withAgentHelp: 2,
    savedMinutes: null,
    movedUp: null,
    recent: [],
    measured: [
      {
        id: 'm1',
        actionNo: 12,
        brandNo: 12,
        kind: 'content_opportunity',
        category: 'recover',
        payload: { title: 'Win back “oat latte”' },
        completedAt: '2026-12-10T10:00:00Z',
        credit: 'you',
        result: { kind: 'rank', platform: 'chatgpt', before: 6, after: 2 },
      },
    ],
    open: 20,
    capped: false,
  },
};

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

async function render(read: () => Promise<unknown>) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MonthSummary
          brandId="b1"
          now={NOW}
          read={read as Parameters<typeof MonthSummary>[0]['read']}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('MonthSummary', () => {
  it('shows the month’s counts, who did the work and the measured gains', async () => {
    const read = vi.fn(async () => ({ ok: true, summary }));
    await render(read);
    expect(read).toHaveBeenCalledWith('b1', expect.objectContaining({ today: expect.any(String) }));
    const tiles = [...container.querySelectorAll<HTMLElement>('[data-tile]')].map((tile) => [
      tile.dataset.tile,
      tile.querySelector('p')?.textContent,
    ]);
    expect(tiles).toEqual([
      ['came', '42'],
      ['accepted', '18'],
      ['completed', '10'],
      ['stuck', '3'],
    ]);
    const split = [...container.querySelectorAll('[data-split]')].map((li) => li.textContent);
    expect(split).toEqual([
      '4 by agents on their own',
      '2 by agents with the team',
      '4 by the team',
    ]);
    const measured = container.querySelector('[data-slot="summary-measured"]')!;
    expect(measured.textContent).toContain('#6');
    expect(measured.textContent).toContain('#2');
  });

  it('copies a few lines for a report', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    await render(async () => ({ ok: true, summary }));
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-action="actions.summary.copy"]')!.click(),
    );
    expect(writeText).toHaveBeenCalledWith(
      [
        'Action Center this month',
        'Came in: 42',
        'Taken on: 18',
        'Done: 10',
        'Stuck: 3',
        'Done by agents: 4 · agents with the team: 2 · team: 4',
        'Position 6 → 2',
      ].join('\n'),
    );
  });

  it('says so when nothing was done and nothing measured, and offers a retry when it fails', async () => {
    await render(async () => ({
      ok: true,
      summary: { ...summary, work: { ...summary.work, completed: 0, measured: [] } },
    }));
    expect(container.textContent).toContain('No actions completed yet this month.');
    expect(container.textContent).toContain('No measured gains yet this month.');

    await render(async () => ({ ok: false }));
    expect(container.textContent).toContain('Couldn’t load the month’s summary'.replace(/’/g, "'"));
  });
});
