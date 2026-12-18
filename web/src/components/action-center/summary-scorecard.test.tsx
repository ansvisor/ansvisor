import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * Summary's "Results by kind" (unified work, PR 6a): History's Scorecard over
 * the past 90 days, by kind or by play, with a link to the KPIs.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock('@/lib/actions/action-scorecard', () => ({ getActionScorecard: vi.fn() }));
vi.mock('@/components/action-center/scorecard-table', () => ({
  ScorecardTable: ({ rows, by }: { rows: unknown[]; by: string }) => (
    <div data-testid="scorecard" data-by={by}>
      {rows.length}
    </div>
  ),
}));

const { SummaryScorecard, SCORECARD_DAYS } = await import('./summary-scorecard');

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

async function render(read: (...args: unknown[]) => Promise<unknown>) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SummaryScorecard
          brandId="b1"
          read={read as Parameters<typeof SummaryScorecard>[0]['read']}
        />
      </NextIntlClientProvider>,
    );
  });
}

describe('SummaryScorecard', () => {
  it('reads the past 90 days by kind, then by play, and links to the KPIs', async () => {
    const read = vi.fn(async () => [{ kind: 'a' }, { kind: 'b' }]);
    const before = Date.now();
    await render(read);
    const [brandId, opts] = read.mock.calls[0] as unknown as [string, { from: string; by: string }];
    expect(brandId).toBe('b1');
    expect(opts.by).toBe('kind');
    const days = (before - Date.parse(opts.from)) / 86_400_000;
    expect(Math.round(days)).toBe(SCORECARD_DAYS);
    expect(container.querySelector('[data-testid="scorecard"]')?.textContent).toBe('2');
    expect(container.textContent).toContain('Results by kind · past 90 days');
    expect(
      container.querySelector('a[data-action="actions.summary.kpis"]')?.getAttribute('href'),
    ).toMatch(/\/dashboard\/action-center\/kpis$/);

    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-action="actions.summary.scorecard.play"]')!
        .click(),
    );
    expect((read.mock.lastCall as unknown as [string, { by: string }])[1].by).toBe('play');
    expect(container.querySelector('[data-testid="scorecard"]')?.getAttribute('data-by')).toBe(
      'play',
    );
  });

  it('offers a retry when the read fails, and reads again', async () => {
    const read = vi.fn(async () => {
      throw new Error('down');
    });
    await render(read);
    const retry = [...container.querySelectorAll('button')].find((b) =>
      /try again|retry/i.test(b.textContent ?? ''),
    );
    expect(retry).toBeTruthy();
    await act(async () => retry!.click());
    expect(read).toHaveBeenCalledTimes(2);
  });
});
