import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { CitationDomainRow, CitationsOverview } from '@/lib/actions/citations';
import type { SourceCategory } from '@/lib/citations/classify';
import { readSheetStatus, writeGoogleSheet } from '@/lib/integrations-client';

vi.mock('@/lib/integrations-client', () => ({
  readSheetStatus: vi.fn(async () => ({ ok: true, value: { configured: false, accountId: null } })),
  writeGoogleSheet: vi.fn(),
}));

/**
 * The Citations page's Unique Domains KPI (follow-up to #1218): it counts the
 * cited domains within the selected source scope, as the Domains tab and the
 * unique URLs under it do (#745).
 */

const { getCitationsOverview, getBrandFilterOptions, getCitationGaps } = vi.hoisted(() => ({
  getCitationsOverview: vi.fn(),
  getBrandFilterOptions: vi.fn(),
  getCitationGaps: vi.fn(),
}));
vi.mock('@/lib/visibility-reads', () => ({
  getCitationsOverview,
  getCitationGaps,
  brandHasCitations: vi.fn(async () => true),
  getTopics: vi.fn(async () => []),
  getBrandPrompts: vi.fn(async () => []),
  getBrandFilterOptions,
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: () => ({ getActiveBrand: () => ({ id: 'b1', name: 'Acme', slug: 'acme' }) }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string }) => <a href={href} {...props} />,
}));
vi.mock('@/components/citations/add-competitor-button', () => ({
  AddCompetitorButton: () => null,
}));
vi.mock('next/dynamic', () => ({ default: () => () => null }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const { default: CitationsPage } = await import('./page');
const { ChatPageSetterContext } = await import('@/components/chat/panel/chat-panel-context');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (domain: string, category: SourceCategory): CitationDomainRow => ({
  domain,
  category,
  models: ['gpt-5'],
  totalCitations: 8,
  avgCitationsPerResult: 2,
  resultsCiting: 4,
  usagePct: 40,
  articleTypes: [],
});

// Five cited domains, two of them the brand's; the server counts the URLs
// within the scope it was asked for.
const overview = (urls: number): CitationsOverview => ({
  rows: [
    row('acme.example', 'you'),
    row('blog.acme.example', 'you'),
    row('rival.example', 'competitor'),
    row('reddit.com', 'forum'),
    row('techcrunch.com', 'editorial'),
  ],
  urlRows: [],
  totals: { domains: 5, urls, citations: 40, results: 10, avgCitationsPerResult: 4 },
  sourceTypeBreakdown: [],
  availableRegions: [],
});

let container: HTMLDivElement;
let root: Root;

async function render(scope: string, query = '') {
  window.history.replaceState(null, '', `/dashboard/citations?scope=${scope}${query}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <CitationsPage />
      </NextIntlClientProvider>,
    );
  });
}

function card(title: string): string {
  const cards = [...container.querySelectorAll('[data-slot="card"]')];
  const found = cards.find((c) => c.textContent?.startsWith(title));
  if (!found) throw new Error(`No card "${title}" in: ${container.textContent}`);
  return found.textContent ?? '';
}

beforeEach(() => {
  getCitationsOverview.mockReset();
  getCitationGaps.mockReset();
  getBrandFilterOptions.mockReset().mockResolvedValue({
    regions: [],
    models: ['chatgpt-web', 'gpt-5-chat-latest', 'perplexity-web'],
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.history.replaceState(null, '', '/');
});

describe('CitationsPage: filtered exports', () => {
  it('exports the sources feeding the selected competitor with the columns of that view', async () => {
    vi.mocked(readSheetStatus).mockResolvedValueOnce({
      ok: true,
      value: { configured: true, accountId: 'account-A' },
    });
    vi.mocked(writeGoogleSheet).mockResolvedValueOnce({
      ok: true,
      value: 'https://docs.google.com/spreadsheets/d/example/edit',
    });
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGaps.mockResolvedValue({
      competitors: [{ id: 'rival', name: 'Rival' }],
      gapDomains: [
        {
          domain: 'all.example',
          category: 'editorial',
          competitorAnswers: 3,
          competitors: ['Rival'],
          strength: 1,
        },
      ],
      byCompetitor: {
        rival: [
          {
            domain: 'rival.example',
            category: 'forum',
            answersFeeding: 2,
            alsoCitesUs: false,
            strength: 0.5,
          },
        ],
      },
    });
    await render('all');
    const click = (label: string) =>
      act(async () =>
        [...document.querySelectorAll('button')].find((b) => b.textContent === label)!.click(),
      );
    await click('Competitor Gaps');
    await click('By competitor');
    await click(messages.sheets.export);
    await click(messages.sheets.send);
    expect(writeGoogleSheet).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        values: [
          ['domain', 'category', 'answers_feeding', 'also_cites_brand', 'strength'],
          ['rival.example', 'forum', 2, false, 0.5],
        ],
      }),
    );
  });
});

describe('CitationsPage: opened with no filters', () => {
  it('opens on every source and the URLs tab, so the first screen has the pages AI cites', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    window.history.replaceState(null, '', '/dashboard/citations');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <CitationsPage />
        </NextIntlClientProvider>,
      );
    });
    expect(getCitationsOverview).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ sourceScope: 'all' }),
    );
    const selected = [...container.querySelectorAll('[role="tab"][aria-selected="true"]')].map(
      (tab) => tab.textContent,
    );
    expect(selected.some((text) => text?.startsWith('URLs'))).toBe(true);
    // The default stays out of the address; Brand is written when picked.
    expect(window.location.search).not.toContain('scope=');
  });
});

describe('CitationsPage: Unique Domains', () => {
  it('counts the domains in the selected scope, beside its URLs', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('own');
    expect(getCitationsOverview).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ sourceScope: 'own' }),
    );
    // Brand: the brand's two domains, not all five.
    expect(card('Unique Domains')).toBe('Unique Domains27 unique URLs');
  });

  it('counts every domain on All', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all');
    expect(card('Unique Domains')).toBe('Unique Domains531 unique URLs');
  });

  it('counts the third-party domains on Third party', async () => {
    getCitationsOverview.mockResolvedValue(overview(12));
    await render('third_party');
    expect(card('Unique Domains')).toBe('Unique Domains212 unique URLs');
  });
});

describe('CitationsPage: a platform from an address', () => {
  it('reads one model of a family as the family, as the dropdown sets it', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all', '&platform=chatgpt-web');
    await act(async () => {});
    expect(getBrandFilterOptions).toHaveBeenCalledExactlyOnceWith('b1');
    // Only the family is read: no load with the one model first.
    expect(getCitationsOverview.mock.calls.map(([, filters]) => filters.platforms)).toEqual([
      ['chatgpt-web,gpt-5-chat-latest'],
    ]);
    expect(new URL(window.location.href).searchParams.get('platform')).toBe(
      'chatgpt-web,gpt-5-chat-latest',
    );
    // The dropdown names it, though no row of this window came from it.
    expect(container.textContent).toContain('ChatGPT');
  });

  it('keeps a family, and a model with no family, asking the brand’s models only for one model', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all', '&platform=chatgpt-web%2Cgpt-5-chat-latest');
    expect(getBrandFilterOptions).not.toHaveBeenCalled();
    expect(getCitationsOverview).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ platforms: ['chatgpt-web,gpt-5-chat-latest'] }),
    );

    act(() => root.unmount());
    root = createRoot(container);
    getCitationsOverview.mockClear();
    await render('all', '&platform=perplexity-web');
    await act(async () => {});
    expect(getCitationsOverview.mock.calls.map(([, filters]) => filters.platforms)).toEqual([
      ['perplexity-web'],
    ]);
  });
});

/**
 * Brand Visibility's Citations tab when a read fails (the owner's ask): a
 * failed read says so with Retry, never "—" cards over "(0)" tabs, and
 * Competitor Gaps never spins on "Checking…" for ever.
 */
describe('CitationsPage: a failed read', () => {
  const retry = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry');

  it('shows the skeleton while it reads, then says it failed, with Retry, and no zeros', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail: (err: Error) => void = () => {};
    getCitationsOverview.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await render('own');
    expect(container.querySelector('[data-testid="citations-skeleton"]')).not.toBeNull();
    expect(container.textContent).not.toContain('No citations');

    await act(async () => fail(new Error('statement timeout')));
    expect(container.textContent).toContain("Couldn't load the citations");
    expect(container.textContent).not.toContain('Domains (0)');
    expect(container.textContent).not.toContain('Total Citations');

    getCitationsOverview.mockResolvedValueOnce(overview(7));
    await act(async () => retry()!.click());
    expect(getCitationsOverview).toHaveBeenCalledTimes(2);
    expect(card('Unique Domains')).toBe('Unique Domains27 unique URLs');
    expect(retry()).toBeUndefined();
    spy.mockRestore();
  });

  it('of Competitor Gaps says so with Retry, not an endless "Checking…"', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGaps.mockRejectedValueOnce(new Error('statement timeout'));
    await render('own');
    const gapsTab = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Competitor Gaps',
    )!;
    await act(async () => gapsTab.click());
    expect(container.textContent).toContain("Couldn't load the competitor gaps");
    expect(container.textContent).not.toContain('Checking citation data');

    getCitationGaps.mockResolvedValueOnce({
      gapDomains: [],
      byCompetitor: {},
      competitors: [],
      ourAnswerCount: 0,
      totalAnswers: 0,
      lowVisibility: false,
    });
    await act(async () => retry()!.click());
    expect(getCitationGaps).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('No gap domains for these filters');
  });
});

// The owner's plan (2026-11-16, item 8): Chat's side panel sees the open tab and the page of
// domains or URLs on screen, by their domain or address, with how many the table has.
describe("CitationsPage: what Chat's side panel sees", () => {
  it('tells the open tab and the rows on screen in the scope, by address first, then by domain', async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(2),
      urlRows: [
        {
          url: 'https://acme.example/pricing',
          domain: 'acme.example',
          category: 'you',
          title: 'Pricing',
          models: ['gpt-5'],
          totalCitations: 5,
          resultsCiting: 3,
          usagePct: 30,
          articleType: null,
        },
        {
          url: 'https://blog.acme.example/guide',
          domain: 'blog.acme.example',
          category: 'you',
          title: '',
          models: ['gpt-5'],
          totalCitations: 2,
          resultsCiting: 2,
          usagePct: 20,
          articleType: null,
        },
      ],
    });
    const setPage = vi.fn();
    window.history.replaceState(null, '', '/dashboard/citations?scope=own');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ChatPageSetterContext.Provider value={setPage}>
            <CitationsPage />
          </ChatPageSetterContext.Provider>
        </NextIntlClientProvider>,
      );
    });
    expect(setPage.mock.lastCall![0].view).toEqual({
      tab: 'urls',
      rows: [
        { ref: 'https://acme.example/pricing', label: 'Pricing' },
        { ref: 'https://blog.acme.example/guide', label: 'https://blog.acme.example/guide' },
      ],
      total: 2,
    });
    const domains = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) =>
      tab.textContent?.startsWith('Domains'),
    )!;
    await act(async () => domains.click());
    expect(setPage.mock.lastCall![0].view).toEqual({
      tab: 'domains',
      rows: [
        { ref: 'acme.example', label: 'acme.example' },
        { ref: 'blog.acme.example', label: 'blog.acme.example' },
      ],
      total: 2,
    });
  });
});
