import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { PromptMoves } from '@/lib/prompt-moves';
import { MovesCard, type MovesCardFilters } from './_moves-card';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));

const moves = (over: Partial<PromptMoves> = {}): PromptMoves => ({
  period: 'week',
  lost: ['a', 'b'],
  won: ['c'],
  wonUnavailable: false,
  comparable: true,
  ...over,
});

const FILTERS: MovesCardFilters = { datePreset: '7d', dateFrom: '', dateTo: '', region: 'de' };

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

async function render(answer: PromptMoves | Error, filters = FILTERS) {
  const read = vi.fn(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MovesCard brandId="b1" filters={filters} read={read} />
      </NextIntlClientProvider>,
    );
  });
  return read;
}

describe('MovesCard', () => {
  it('counts the lost and won prompts, each half opening Tracked Prompts on its filter', async () => {
    const read = await render(moves());
    expect(read).toHaveBeenCalledWith('b1', { period: 'week', region: 'de' });
    expect(container.textContent).toContain('The last 7 days against the 7 days before');
    const lost = container.querySelector('[data-move="lost"]')!;
    expect(lost.textContent).toContain('Lost prompts2');
    expect(lost.getAttribute('href')).toBe(
      '/dashboard/prompts?performance=lost&range=7d&region=de',
    );
    const won = container.querySelector('[data-move="won"]')!;
    expect(won.textContent).toContain('Won prompts1');
    expect(won.getAttribute('href')).toBe('/dashboard/prompts?performance=won&range=7d&region=de');
    expect(
      container.querySelector('[data-action="insights.moves.details"]')!.getAttribute('href'),
    ).toBe('/dashboard/insights/lost?region=de');
  });

  it('reads the period closest to the range', async () => {
    const read = await render(moves(), { ...FILTERS, datePreset: '90d', region: '' });
    expect(read).toHaveBeenCalledWith('b1', { period: 'month', region: null });
    expect(
      container.querySelector('[data-action="insights.moves.details"]')!.getAttribute('href'),
    ).toBe('/dashboard/insights/lost?period=month');
  });

  it('shows a dash for Won when it was too large to count', async () => {
    await render(moves({ wonUnavailable: true, won: [] }));
    expect(container.querySelector('[data-move="won"]')!.textContent).toContain('Won prompts–');
  });

  // Gone and back again on every range, it moved the page under it.
  it('keeps the last counts, dimmed, under their own period while a new one is read', async () => {
    await render(moves());
    let answer: (value: PromptMoves) => void = () => {};
    const card = () => container.querySelector('[data-testid="moves-card"]');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <MovesCard
            brandId="b1"
            filters={{ ...FILTERS, datePreset: '30d' }}
            read={() => new Promise((resolve) => (answer = resolve))}
          />
        </NextIntlClientProvider>,
      );
    });
    expect(card()!.getAttribute('aria-busy')).toBe('true');
    expect(card()!.textContent).toContain(messages.insights.moves.period.week);
    await act(async () => answer(moves({ period: 'month', lost: ['a', 'b', 'd'] })));
    expect(card()!.getAttribute('aria-busy')).toBeNull();
    expect(card()!.textContent).toContain(messages.insights.moves.period.month);
    expect(container.querySelector('[data-move="lost"]')!.textContent).toContain('3');
  });

  it('hides when both are 0, with too little data, or on a failed read', async () => {
    await render(moves({ lost: [], won: [] }));
    expect(container.textContent).toBe('');
    await render(moves({ comparable: false }));
    expect(container.textContent).toBe('');
    await render(new Error('down'));
    expect(container.textContent).toBe('');
  });
});
