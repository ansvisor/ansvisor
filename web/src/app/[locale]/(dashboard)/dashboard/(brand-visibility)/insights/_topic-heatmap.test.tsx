import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { TopicCompetitors } from '@/lib/insights-topics';
import { HEAT_PILL } from '@/lib/heat-pill';
import { TopicHeatmap } from './_topic-heatmap';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const named = (mentionAnswers: number) => ({
  mentionAnswers,
  citationAnswers: mentionAnswers,
  sumInvPosition: mentionAnswers,
  positionCount: mentionAnswers,
});
const topics: TopicCompetitors[] = [
  {
    topicId: 't1',
    name: 'Trail',
    prompts: 5,
    answers: 100,
    brand: named(80),
    competitors: { n: named(20) },
  },
  {
    topicId: 't2',
    name: 'Road',
    prompts: 5,
    answers: 100,
    brand: named(10),
    competitors: { n: named(60) },
  },
];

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

describe('TopicHeatmap', () => {
  it('writes rival brands as they write themselves, up to two lines, never cut (owner, 24 Dec 2026)', () => {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <TopicHeatmap
            topics={topics}
            columns={[
              { key: 'you', name: 'Hoka' },
              { key: 'n', name: 'Nike' },
            ]}
          />
        </NextIntlClientProvider>,
      ),
    );
    const names = [...container.querySelectorAll<HTMLElement>('[data-slot="heatmap-brand"]')];
    expect(names.map((n) => n.textContent)).toEqual(['You', 'Nike']);
    for (const name of names) {
      expect(name.className).toContain('line-clamp-2');
      expect(name.className).not.toContain('truncate');
    }
    // The rival is not in capitals; "You" keeps the heading's.
    expect(names[1].className).toContain('normal-case');
    expect(names[0].className).not.toContain('normal-case');
    // Topic names in full, wrapped between words, never cut on one line.
    const topicNames = [...container.querySelectorAll<HTMLElement>('[data-slot="heatmap-topic"]')];
    expect(topicNames.map((n) => n.textContent)).toEqual(['Trail', 'Road']);
    for (const name of topicNames) {
      expect(name.className).toContain('break-words');
      expect(name.className).not.toMatch(/truncate|line-clamp/);
      expect(name.closest('td')!.className).not.toContain('truncate');
    }
  });

  it('shows each score as the amber pill You vs. rivals uses, strongest for the best', () => {
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <TopicHeatmap
            topics={topics}
            columns={[
              { key: 'you', name: 'Hoka' },
              { key: 'n', name: 'Nike' },
            ]}
          />
        </NextIntlClientProvider>,
      ),
    );
    const cells = [...container.querySelectorAll<HTMLElement>('[data-slot="topic-cell"]')];
    expect(cells).toHaveLength(4);
    for (const cell of cells) {
      expect(cell.className).toContain(HEAT_PILL);
      expect(cell.style.backgroundColor).toContain('var(--color-amber-500)');
      // No fixed greys or browns left.
      expect(cell.className).not.toMatch(/bg-\[#/);
    }
    const strengths = cells.map((c) => Number(/(\d+)%/.exec(c.style.backgroundColor)?.[1]));
    expect(Math.max(...strengths)).toBe(60);
  });

  describe('beside a taller card', () => {
    const many = Array.from({ length: 24 }, (_, i) => ({
      ...topics[0],
      topicId: `m${i}`,
      name: `Topic ${i}`,
    }));
    const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;
    const shownRows = () =>
      [...container.querySelectorAll<HTMLTableRowElement>('tbody tr')].filter((r) => !r.hidden);
    /** The table starts 100px down its card; a row is 40px. */
    const place = (besideTop: number, besideHeight: number) => {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          disconnect() {}
        },
      );
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.dataset.beside !== undefined) return box(besideTop, besideHeight);
        if (this.tagName === 'TBODY') return box(100, 0);
        if (this.tagName === 'TR') {
          const rows = [...this.parentElement!.children] as HTMLTableRowElement[];
          const before = rows.slice(0, rows.indexOf(this as HTMLTableRowElement));
          return box(100 + 40 * before.filter((r) => !r.hidden).length, this.hidden ? 0 : 40);
        }
        return box(0, 0);
      });
    };
    const render = (list: TopicCompetitors[]) =>
      act(() =>
        root.render(
          <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
            <div data-beside="" />
            <TopicHeatmap topics={list} columns={[{ key: 'you', name: 'Hoka' }]} />
          </NextIntlClientProvider>,
        ),
      );
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it('shows the topics that fit down to its bottom, and Show all the rest', () => {
      place(0, 700);
      render(many);
      // 700 less 32 for the button: 14 rows of 40 under the 100 above them.
      expect(shownRows()).toHaveLength(14);
      const all = [...container.querySelectorAll('button')].find(
        (b) => b.textContent === 'Show all 24',
      )!;
      act(() => all.click());
      expect(shownRows()).toHaveLength(24);
    });

    it('needs no button when every topic fits, and keeps six under each other', () => {
      place(0, 700);
      render(many.slice(0, 15));
      expect(shownRows()).toHaveLength(15);
      expect(container.textContent).not.toContain('Show all');

      act(() => root.render(null));
      place(-900, 700);
      render(many);
      expect(shownRows()).toHaveLength(6);
    });
  });
});
