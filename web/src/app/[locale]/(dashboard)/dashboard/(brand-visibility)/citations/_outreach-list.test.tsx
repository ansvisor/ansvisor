import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CitationOutreach, CitationOutreachRow } from '@/lib/actions/citations';
import type { FavoriteSites } from '@/lib/actions/favorite-sites';
import { OutreachListTab, shownOutreachRows } from './_outreach-list';

/**
 * Citations › Outreach list (growth plan items 13–14): each site with a few
 * of its pages, prompts and competitors, the rest counted, its answers and
 * when it was last cited; an empty list, a read in flight and a failed read
 * each say so.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const site = (over: Partial<CitationOutreachRow> = {}): CitationOutreachRow => ({
  domain: 'reviews.example',
  category: 'review',
  answers: 1234,
  presentAnswers: 56,
  lastSeen: '2026-10-19T08:00:00+00:00',
  competitors: ['Rival One', 'Rival Two', 'Rival Three', 'Rival Four', 'Rival Five'],
  pages: [
    { url: 'https://reviews.example/best-tools', title: 'Best tools', answers: 9 },
    { url: 'https://reviews.example/compare?for=teams', title: '', answers: 4 },
    { url: 'https://reviews.example/', title: '', answers: 2 },
    { url: 'https://reviews.example/old', title: 'Old list', answers: 1 },
  ],
  pageCount: 25,
  prompts: [
    { id: 'p1', text: 'best tool for teams', answers: 9 },
    { id: 'p2', text: 'tool alternatives', answers: 4 },
    { id: 'p3', text: 'cheapest tool', answers: 1 },
  ],
  promptCount: 3,
  ...over,
});

let container: HTMLDivElement;
let root: Root;
const onRetry = vi.fn();
const onFavorite = vi.fn();

async function render(props: {
  outreach: CitationOutreach | null;
  loading?: boolean;
  failed?: boolean;
  favorites?: FavoriteSites;
}) {
  const rows = props.outreach?.rows.length ?? 0;
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <OutreachListTab
          loading={props.loading ?? false}
          outreach={props.outreach}
          rows={props.outreach?.rows ?? []}
          scope="all"
          onScopeChange={() => {}}
          favorites={props.favorites ?? null}
          onFavorite={onFavorite}
          failed={props.failed ?? false}
          onRetry={onRetry}
          page={1}
          totalPages={1}
          start={0}
          end={rows}
          onPage={() => {}}
        />
      </NextIntlClientProvider>,
    );
  });
}

const row = (domain: string) =>
  container.querySelector<HTMLElement>(`[data-outreach-domain="${domain}"]`);

beforeEach(() => {
  onRetry.mockReset();
  onFavorite.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('OutreachListTab', () => {
  it('stars a site, counts the starred ones and lists them alone', async () => {
    const outreach = {
      rows: [site(), site({ domain: 'news.example' })],
      total: 2,
      neverTotal: 0,
      stores: 0,
    };
    await render({ outreach, favorites: { domains: ['news.example'], canEdit: true } });
    const star = (domain: string) =>
      container.querySelector<HTMLButtonElement>(`[data-outreach-star="${domain}"]`);
    expect(star('news.example')?.getAttribute('aria-pressed')).toBe('true');
    act(() => star('reviews.example')!.click());
    act(() => star('news.example')!.click());
    expect(onFavorite.mock.calls).toEqual([
      ['reviews.example', true],
      ['news.example', false],
    ]);
    const chips = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(chips).toContain('Favorites1');
    expect(shownOutreachRows(outreach, 'favorites', ['news.example'])).toEqual([outreach.rows[1]]);

    // Someone who can't change them sees the stars that are there.
    await render({ outreach, favorites: { domains: ['news.example'], canEdit: false } });
    expect(star('news.example')?.disabled).toBe(true);
    expect(star('reviews.example')).toBeNull();
  });

  it('lists each site with its pages, prompts and competitors, the rest counted', async () => {
    await render({ outreach: { rows: [site()], total: 1, neverTotal: 0, stores: 0 } });

    const headers = [...container.querySelectorAll('th')].map((th) => th.textContent);
    expect(headers).toEqual([
      'Site',
      'Pages cited',
      'Prompts',
      'Competitors named',
      'Answers · last cited',
    ]);

    const tr = row('reviews.example')!;
    const cells = [...tr.querySelectorAll('td')];
    // A page without a title by its path, the home page by its site.
    const pages = [...cells[1].querySelectorAll('a')];
    expect(pages.map((a) => a.textContent)).toEqual([
      'Best tools',
      '/compare?for=teams',
      'reviews.example',
    ]);
    expect(pages.map((a) => a.getAttribute('href'))).toEqual([
      'https://reviews.example/best-tools',
      'https://reviews.example/compare?for=teams',
      'https://reviews.example/',
    ]);
    expect(pages[0].getAttribute('title')).toBe('Best tools · Cited in 9 answers');
    expect(cells[1].textContent).toContain('+22 more');

    expect(cells[2].textContent).toBe('best tool for teamstool alternatives+1 more');
    expect(cells[3].textContent).toBe('Rival OneRival TwoRival Three+2 more');
    expect(cells[4].textContent).toBe('1,23456 answers with youOct 19, 2026');
  });

  it('counts nothing more when every page, prompt and competitor is shown', async () => {
    await render({
      outreach: {
        rows: [
          site({
            competitors: ['Rival One'],
            pages: [{ url: 'https://reviews.example/a', title: 'A', answers: 2 }],
            pageCount: 1,
            prompts: [{ id: 'p1', text: 'best tool', answers: 2 }],
            promptCount: 1,
          }),
        ],
        total: 1,
        neverTotal: 0,
        stores: 0,
      },
    });
    expect(row('reviews.example')!.textContent).not.toContain('more');
    expect(container.textContent).not.toContain('Top 1 of');
  });

  it('says when it shows the top sites of more', async () => {
    await render({ outreach: { rows: [site()], total: 340, neverTotal: 0, stores: 0 } });
    expect(container.textContent).toContain('Top 1 of 340 sites');
  });

  it('says when no site is left for the filters', async () => {
    await render({ outreach: { rows: [], total: 0, neverTotal: 0, stores: 0 } });
    expect(container.textContent).toContain('No outreach sites for these filters');
    expect(container.querySelector('table')).toBeNull();
  });

  it('says how many stores and company sites it left out, why behind an (i)', async () => {
    await render({ outreach: { rows: [site()], total: 1, neverTotal: 0, stores: 4 } });
    const note = container.querySelector('[data-outreach-stores]')!;
    expect(note.textContent).toMatch(/^Stores and company sites left out: 4Stores, marketplaces/);
    expect(note.querySelector('button')!.getAttribute('aria-label')).toBe("Why they're left out");

    // Said with an empty list too: every site may have been a store.
    await render({ outreach: { rows: [], total: 0, neverTotal: 0, stores: 2 } });
    expect(container.querySelector('[data-outreach-stores]')!.textContent).toMatch(
      /^Stores and company sites left out: 2/,
    );

    await render({ outreach: { rows: [site()], total: 1, neverTotal: 0, stores: 0 } });
    expect(container.querySelector('[data-outreach-stores]')).toBeNull();
  });

  it('shows its rows’ outline while it reads, and says a failed read with Retry', async () => {
    await render({ outreach: null, loading: true });
    expect(container.querySelector('[data-slot="rows-loading"]')).not.toBeNull();
    expect(container.querySelector('[role="status"]')).not.toBeNull();

    await render({ outreach: null, failed: true });
    expect(container.textContent).toContain("Couldn't load the outreach list");
    const retry = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!;
    await act(async () => retry.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
