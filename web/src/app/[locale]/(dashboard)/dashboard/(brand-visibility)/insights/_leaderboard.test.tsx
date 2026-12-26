import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { composePicture } from '@/lib/card-image';
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { Leaderboard } from './_leaderboard';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
vi.mock('@/components/chat/panel/ask-about-this', () => ({ AskAboutThis: () => null }));

/** A brand on the board; only what its line reads. */
const brand = (over: Partial<CompetitorComparisonEntry>) =>
  ({
    name: 'Brand',
    isOwnBrand: false,
    competitorId: undefined,
    visiblePrompts: 0,
    promptCount: 200,
    score: 10,
    scoreChange: null,
    mentionAnswers: 0,
    citationAnswers: 0,
    positionFactor: null,
    ...over,
  }) as unknown as CompetitorComparisonEntry;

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

describe('the leaderboard', () => {
  it('counts the prompts each brand shows up in, out of the prompts with answers', () => {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Leaderboard
            brands={[
              brand({ name: 'Rival', competitorId: 'c1', visiblePrompts: 60, score: 30 }),
              brand({ name: 'Mine', isOwnBrand: true, visiblePrompts: 20, score: 8 }),
            ]}
            providerRows={[]}
            platforms={null}
          />
        </NextIntlClientProvider>,
      );
    });
    const text = container.textContent ?? '';
    expect(text).toContain('20/200 prompts · Coverage 10%');
    expect(text).toContain('60/200 prompts · Coverage 30%');
  });

  it('shows each brand’s change, but none for a brand whose figures are old', () => {
    const board = (stale: boolean) => (
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <Leaderboard
          brands={[
            brand({ name: 'Rival', competitorId: 'c1', score: 30, scoreChange: 2.5 }),
            brand({ name: 'Mine', isOwnBrand: true, score: 8, scoreChange: -1.5 }),
          ]}
          providerRows={[]}
          platforms={null}
          stale={stale}
        />
      </NextIntlClientProvider>
    );
    act(() => root.render(board(false)));
    // Where each score came from (#3815), never a bare difference.
    expect(container.textContent).toContain('↑ from 27.5');
    expect(container.textContent).toContain('↓ from 9.5');
    act(() => root.render(board(true)));
    expect(container.textContent).not.toContain('↑');
    expect(container.textContent).not.toContain('↓');
    expect(container.textContent).toContain('Rival');
  });

  it('shows no change in a brand’s first days', () => {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Leaderboard
            brands={[
              brand({ name: 'Rival', competitorId: 'c1', score: 30, scoreChange: 2.5 }),
              brand({ name: 'Mine', isOwnBrand: true, score: 8, scoreChange: -1.5 }),
            ]}
            providerRows={[]}
            platforms={null}
            firstDays
          />
        </NextIntlClientProvider>,
      ),
    );
    expect(container.textContent).not.toContain('↑');
    expect(container.textContent).not.toContain('↓');
    expect(container.textContent).toContain('30');
  });

  it('lights your row, and only yours, when the pointer comes onto it', async () => {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <Leaderboard
            brands={[
              brand({ name: 'Rival', competitorId: 'c1', score: 30 }),
              brand({ name: 'Mine', isOwnBrand: true, score: 8 }),
            ]}
            providerRows={[]}
            platforms={null}
          />
        </NextIntlClientProvider>,
      );
    });
    const rows = [...container.querySelectorAll('li > div')];
    expect(rows.map((row) => row.classList.contains('brand-shine'))).toEqual([false, true]);
    await act(async () => rows[1].dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(rows[1].getAttribute('data-brand-shine')).toBe('play');
    await act(async () => rows[0].dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    expect(rows[0].getAttribute('data-brand-shine')).toBeNull();
  });

  it('keeps the places it leaves out in the picture', () => {
    act(() => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <div data-card="">
            <Leaderboard
              brands={Array.from({ length: 12 }, (_, i) =>
                brand({ name: `Brand ${i + 1}`, isOwnBrand: i === 10, score: 40 - i }),
              )}
              providerRows={[]}
              platforms={null}
            />
          </div>
        </NextIntlClientProvider>,
      );
    });
    const page = composePicture(container.querySelector<HTMLElement>('[data-card]')!, {
      meta: '',
      footer: false,
      logo: null,
      rows: () => '',
    });
    const lines = Array.from(page.querySelectorAll('li'), (li) => li.textContent);
    expect(lines).toHaveLength(6);
    expect(lines[1]).toContain('Brand 2');
    expect(lines[2]).toBe('7 more');
    expect(lines[3]).toContain('Brand 10');
  });
});
