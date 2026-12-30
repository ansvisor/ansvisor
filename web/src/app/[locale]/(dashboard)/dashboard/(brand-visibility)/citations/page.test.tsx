import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type {
  CitationDomainRow,
  CitationOutreach,
  CitationsOverview,
  CitationSocial,
  CitationYoutube,
} from '@/lib/actions/citations';
import type { SourceCategory } from '@/lib/citations/classify';
import { readSheetStatus, writeGoogleSheet } from '@/lib/integrations-client';
import { emptyHeaders, prohibitedLabels, unnamedControls } from '@/lib/a11y-checks';

vi.mock('@/lib/integrations-client', () => ({
  readSheetStatus: vi.fn(async () => ({ ok: true, value: { configured: false, accountId: null } })),
  writeGoogleSheet: vi.fn(),
}));

/**
 * The Citations page's Unique Domains KPI (follow-up to #1218): it counts the
 * cited domains within the selected source scope, as the Domains tab and the
 * unique URLs under it do (#745).
 */

const {
  getCitationsOverview,
  getBrandFilterOptions,
  getCitationGapPages,
  getCitationGaps,
  getCitationOutreach,
  getCitationYoutube,
  getCitationYoutubePrompts,
  getCitationDecay,
  getCitationDecayDetail,
  getCitationRise,
  getCitationRiseDetail,
  getCitationGoogleVsAi,
  getCitationSocial,
  getCitationSocialPrompts,
  getCitationRedditCommunities,
  getCitationClassTrend,
  getCitationPositionSummary,
  getOwnCitedPages,
  getTopics,
  getBrandPrompts,
  getYoutubeOwnMarks,
  setYoutubeVideoOwn,
  addYoutubeChannel,
  removeYoutubeChannel,
} = vi.hoisted(() => ({
  getYoutubeOwnMarks: vi.fn(),
  setYoutubeVideoOwn: vi.fn(async () => undefined),
  addYoutubeChannel: vi.fn(async ({ handle }: { handle: string }) => handle.toLowerCase()),
  removeYoutubeChannel: vi.fn(async () => undefined),
  getCitationGoogleVsAi: vi.fn(),
  getCitationDecay: vi.fn(),
  getCitationSocial: vi.fn(),
  getCitationSocialPrompts: vi.fn(),
  getCitationRedditCommunities: vi.fn(),
  getCitationDecayDetail: vi.fn(),
  getCitationRise: vi.fn(),
  getCitationRiseDetail: vi.fn(),
  getCitationYoutube: vi.fn(),
  getCitationYoutubePrompts: vi.fn(),
  getCitationClassTrend: vi.fn(async (): Promise<unknown> => null),
  getCitationPositionSummary: vi.fn(async (): Promise<unknown> => null),
  getOwnCitedPages: vi.fn(async (): Promise<unknown> => null),
  getCitationsOverview: vi.fn(),
  getBrandFilterOptions: vi.fn(),
  getCitationGapPages: vi.fn(),
  getCitationGaps: vi.fn(),
  getCitationOutreach: vi.fn(),
  getTopics: vi.fn(async (): Promise<unknown[]> => []),
  getBrandPrompts: vi.fn(async (): Promise<unknown[]> => []),
}));
vi.mock('@/lib/visibility-reads', () => ({
  getCitationsOverview,
  getCitationGapPages,
  getCitationGaps,
  getCitationOutreach,
  getCitationYoutube,
  getCitationYoutubePrompts,
  getCitationDecay,
  getCitationDecayDetail,
  getCitationRise,
  getCitationRiseDetail,
  getCitationGoogleVsAi,
  getCitationSocial,
  getCitationSocialPrompts,
  getCitationRedditCommunities,
  getCitationClassTrend,
  getCitationPositionSummary,
  getOwnCitedPages,
  brandHasCitations: vi.fn(async () => true),
  getTopics,
  getBrandPrompts,
  getBrandFilterOptions,
  getYoutubeOwnMarks,
}));
vi.mock('@/lib/actions/favorite-sites', () => ({
  getFavoriteSites: vi.fn(async () => ({ domains: [], canEdit: true })),
  setFavoriteSite: vi.fn(),
}));
vi.mock('@/lib/actions/youtube-own', () => ({
  setYoutubeVideoOwn,
  addYoutubeChannel,
  removeYoutubeChannel,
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
vi.mock('@/lib/white-label/export-name', () => ({
  exportFileName: async (rest: string) => rest,
}));

const { default: CitationsPage } = await import('./page');
const { ChatPageSetterContext, ChatPanelContext } =
  await import('@/components/chat/panel/chat-panel-context');
type ChatPanelState = import('@/components/chat/panel/chat-panel-context').ChatPanelState;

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

// Competitor Gaps, read with the overview for Source classes (plan item 05).
const noGaps = {
  sites: [],
  sitesByCompetitor: {},
  siteTotals: {},
  gapDomains: [],
  byCompetitor: {},
  competitors: [],
  ourAnswerCount: 0,
  totalAnswers: 0,
  lowVisibility: false,
};

// The Outreach list (growth plan items 13–14), read when its tab opens.
const outreachList: CitationOutreach = {
  total: 3,
  neverTotal: 1,
  stores: 0,
  rows: [
    {
      domain: 'reviews.example',
      category: 'review',
      answers: 4,
      presentAnswers: 6,
      lastSeen: '2026-10-19T08:00:00+00:00',
      competitors: ['Rival', 'Other Rival'],
      pages: [
        { url: 'https://reviews.example/best-tools', title: 'Best tools', answers: 3 },
        { url: 'https://reviews.example/compare', title: '', answers: 1 },
      ],
      pageCount: 2,
      prompts: [{ id: 'p1', text: 'best tool for teams', answers: 4 }],
      promptCount: 1,
    },
  ],
};

const urlRow = (url: string, domain: string, category: SourceCategory) => ({
  url,
  domain,
  category,
  title: url,
  models: ['gpt-5'],
  totalCitations: 3,
  resultsCiting: 2,
  usagePct: 20,
  articleType: null,
});

let container: HTMLDivElement;
let root: Root;

/** The page's filters as every read but the overview gets them: without the source scope. */
function sharedFilters() {
  const filters = { ...getCitationsOverview.mock.lastCall![1] };
  delete filters.sourceScope;
  return filters;
}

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

const VIDEO = 'dQw4w9WgXcQ';
const youtubeList: CitationYoutube = {
  videos: [
    {
      videoId: VIDEO,
      url: `https://www.youtube.com/watch?v=${VIDEO}`,
      title: 'Running shoe guide',
      citations: 8,
      answers: 7,
      models: ['gpt-5'],
      urls: [`https://www.youtube.com/watch?v=${VIDEO}`, `https://youtu.be/${VIDEO}`],
      isShort: false,
    },
  ],
  pages: [
    {
      url: 'https://www.youtube.com/@Acme',
      title: 'Acme',
      channel: '@acme',
      citations: 2,
      answers: 2,
      models: ['gpt-5'],
    },
  ],
  totals: { citations: 10, results: 40 },
};

const DECAY_URL = 'https://acme.com/guides/waterproof-boots';
const decayPage = (
  url: string,
  owner: 'you' | 'competitor' | 'other',
  status: 'stopped' | 'fading',
) => ({
  url,
  domain: new URL(url).hostname,
  urlIds: [7, 8],
  title: url === DECAY_URL ? 'How to waterproof boots' : null,
  owner,
  competitor: owner === 'competitor' ? 'Northpeak' : null,
  status,
  peakDay: '2026-12-04',
  peakCitations: 19,
  nowCitations: status === 'stopped' ? 0 : 6,
  lastCited: '2026-12-13',
  decline: status === 'stopped' ? 1 : 0.68,
  days: 9,
  daily: [2, null, 3, 0, 0],
  peakIndex: 2,
});
const decayDetail = {
  pairs: [
    {
      promptId: 'p1',
      promptText: 'how to waterproof leather boots',
      model: 'chatgpt-web',
      before: 6,
      now: 0,
      lastCited: '2026-12-13',
      answersSince: 9,
      instead: [
        {
          url: 'https://northpeak.com/blog/boot-care',
          domain: 'northpeak.com',
          title: null,
          citations: 5,
          owner: 'competitor',
          competitor: 'Northpeak',
        },
      ],
    },
    {
      promptId: 'p2',
      promptText: 'leather boots wet weather tips',
      model: 'perplexity-web',
      before: 2,
      now: 1,
      lastCited: '2026-12-21',
      answersSince: null,
      instead: [],
    },
  ],
  prompts: 2,
  platforms: 2,
  stillCited: 1,
};
const googleVsAiPage = (
  key: string,
  label: 'googleOnly' | 'aiOnly' | 'both',
  google: { clicks: number; impressions: number; position: number | null } | null,
  citations: number,
  answers = citations,
  platforms = 1,
) => ({
  key,
  url: `https://acme.example${key}`,
  title: null,
  google,
  ai: { citations, answers, platforms },
  label,
});

const googleVsAiList = {
  status: 'ok' as const,
  window: { dayFrom: '2026-11-25', dayTo: '2026-12-22' },
  pages: [
    googleVsAiPage('/boots', 'googleOnly', { clicks: 2140, impressions: 30000, position: 3.1 }, 0),
    googleVsAiPage('/ratings', 'aiOnly', null, 22, 20, 3),
    googleVsAiPage('/guide', 'both', { clicks: 900, impressions: 9000, position: 1.8 }, 37, 33, 5),
  ],
  totals: { pages: 3, googleOnly: 1, aiOnly: 1, both: 1, neither: 4, googleOnlyClicks: 2140 },
};

const decayList = {
  status: 'ok',
  window: { dayFrom: '2026-11-24', dayTo: '2026-12-23', adjusted: null },
  pages: [
    decayPage(DECAY_URL, 'you', 'stopped'),
    decayPage('https://northpeak.com/blog/tents', 'competitor', 'fading'),
  ],
  totals: { pages: 2, yours: 1, lostPerWeek: 32 },
};

const risePage = (url: string, owner: 'you' | 'competitor', now: number, prev: number) => ({
  url,
  domain: new URL(url).hostname,
  urlIds: [9],
  title: null,
  owner,
  competitor: owner === 'competitor' ? 'Northpeak' : null,
  status: prev === 0 ? 'new' : 'rising',
  now,
  prev,
  daily: [0, null, 1, 4, 5],
  nowIndex: 3,
});
const riseWeeks = { prevFrom: '2026-12-10', nowFrom: '2026-12-17' };
const riseList = {
  status: 'ok',
  window: decayList.window,
  weeks: riseWeeks,
  pages: [
    risePage('https://northpeak.com/blog/laces', 'competitor', 33, 10),
    risePage('https://acme.com/guides/insoles', 'you', 9, 0),
  ],
  totals: { pages: 2, yours: 1 },
};
const riseDetail = {
  pairs: [
    { promptId: 'p1', promptText: 'best boot laces', model: 'chatgpt-web', prev: 2, now: 11 },
  ],
  prompts: 1,
  platforms: 1,
};

const THREAD = 'https://www.reddit.com/r/running/comments/abc123/acme_vs_rival/';
const socialList: CitationSocial = {
  posts: [
    {
      channel: 'reddit',
      key: 'abc123',
      url: THREAD,
      title: 'Acme vs Rival for marathons?',
      community: 'running',
      citations: 6,
      answers: 4,
      models: ['gpt-5'],
      urls: [THREAD, 'https://redd.it/abc123'],
      isShort: false,
    },
  ],
  pages: [],
  trends: { reddit: { days: [1, 2, 3], last: 6, previous: 3 } },
  shares: { reddit: { answers: 4, brand: 1, competitors: { c1: 2 } } },
  communityTrends: { running: { days: [1, 2, 3], last: 6, previous: 0 } },
  competitors: [{ id: 'c1', name: 'Rival' }],
};

function card(title: string): string {
  const cards = [...container.querySelectorAll('[data-slot="card"]')];
  const found = cards.find((c) => c.textContent?.startsWith(title));
  if (!found) throw new Error(`No card "${title}" in: ${container.textContent}`);
  return found.textContent ?? '';
}

beforeEach(() => {
  getCitationsOverview.mockReset();
  getCitationPositionSummary.mockReset();
  getCitationPositionSummary.mockResolvedValue(null);
  getCitationGaps.mockReset().mockResolvedValue(noGaps);
  getCitationOutreach.mockReset().mockResolvedValue(outreachList);
  getCitationYoutube.mockReset().mockResolvedValue(youtubeList);
  getYoutubeOwnMarks.mockReset().mockResolvedValue({ handles: [], videoIds: [], canEdit: true });
  setYoutubeVideoOwn.mockClear();
  addYoutubeChannel.mockClear();
  removeYoutubeChannel.mockClear();
  getCitationDecay.mockReset().mockResolvedValue(decayList);
  getCitationDecayDetail.mockReset().mockResolvedValue(decayDetail);
  getCitationRise.mockReset().mockResolvedValue(riseList);
  getCitationRiseDetail.mockReset().mockResolvedValue(riseDetail);
  getCitationGoogleVsAi.mockReset().mockResolvedValue(googleVsAiList);
  getCitationSocial.mockReset().mockResolvedValue(socialList);
  getCitationSocialPrompts.mockReset().mockResolvedValue([
    {
      promptId: 'p1',
      promptText: 'best marathon shoes',
      answers: 3,
      named: 1,
      models: ['gpt-5'],
    },
  ]);
  getCitationRedditCommunities
    .mockReset()
    .mockResolvedValue([{ name: 'running', answers: 4, brand: 1, competitors: { c1: 2 } }]);
  getCitationYoutubePrompts
    .mockReset()
    .mockResolvedValue([{ promptId: 'p1', promptText: 'how to pick running shoes', answers: 3 }]);
  getCitationYoutubePrompts
    .mockReset()
    .mockResolvedValue([{ promptId: 'p1', promptText: 'how to pick running shoes', answers: 3 }]);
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

const gapSite = (domain: string, gapAnswers: number, presentAnswers: number) => ({
  domain,
  category: 'forum' as const,
  gapAnswers,
  presentAnswers,
  competitors: ['Rival'],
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
      ...noGaps,
      competitors: [
        { id: 'other', name: 'Other' },
        { id: 'rival', name: 'Rival' },
      ],
      siteTotals: { other: 1, rival: 150 },
      sites: [gapSite('all.example', 5, 9)],
      sitesByCompetitor: {
        other: [gapSite('other.example', 3, 0)],
        rival: [gapSite('rival.example', 2, 7)],
      },
      gapDomains: [
        {
          domain: 'never.example',
          category: 'editorial',
          competitorAnswers: 3,
          competitors: ['Rival'],
          strength: 1,
        },
      ],
    });
    await render('all');
    const click = (label: string) =>
      act(async () =>
        [...document.querySelectorAll('button')]
          .find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!
          .click(),
      );
    await click('Competitor Gaps');
    // By competitor is the first view, and the open one.
    const views = [...document.querySelectorAll('[aria-label="Competitor Gaps"] button')];
    expect(views.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['By competitor', 'true'],
      ['All competitors', 'false'],
    ]);
    // The first competitor's sites until another is picked.
    const listed = () =>
      [...container.querySelectorAll('[data-gap-site]')].map((el) =>
        el.getAttribute('data-gap-site'),
      );
    expect(listed()).toEqual(['other.example']);
    // The competitors are named as a group for screen readers (#3452).
    const rivals = document.querySelector('[role="group"][aria-label="Competitor"]')!;
    await act(async () =>
      rivals.querySelector<HTMLButtonElement>('[data-gap-rival="rival"]')!.click(),
    );
    expect(listed()).toEqual(['rival.example']);
    expect(container.textContent).toContain('When AI names Rival and not Acme');
    expect(container.textContent).toContain('Top 1 of 150 sites');
    expect(container.querySelector('[data-gap-site]')!.textContent).toContain('Reply in a thread');
    await click(messages.sheets.export);
    await click(messages.sheets.send);
    expect(writeGoogleSheet).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({
        values: [
          ['Domain', 'Category', 'Competitor answers', 'Answers that name you', 'Competitors'],
          ['rival.example', 'Forum', 2, 7, 'Rival'],
        ],
      }),
    );
  });
});

const gapPage = (path: string, gapAnswers: number, presentAnswers: number) => ({
  domain: 'youtube.com',
  category: 'social' as const,
  url: `https://www.youtube.com/watch?v=${path}`,
  title: `Video ${path}`,
  gapAnswers,
  presentAnswers,
  prompts: [{ id: 'p1', text: 'best tool for teams', gapAnswers, presentAnswers }],
  promptCount: 1,
});

describe('CitationsPage: Competitor Gaps, page by page', () => {
  const PAGES = {
    pages: [gapPage('aaa', 4, 0), gapPage('bbb', 2, 1), gapPage('ccc', 0, 3)],
    totals: { missing: 1, sometimes: 1, present: 1 },
  };
  const open = async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGaps.mockResolvedValue({
      ...noGaps,
      competitors: [{ id: 'rival', name: 'Rival' }],
      siteTotals: { rival: 2 },
      sites: [gapSite('youtube.com', 6, 4)],
      sitesByCompetitor: { rival: [gapSite('youtube.com', 6, 4), gapSite('forum.example', 2, 0)] },
    });
    await render('all');
    await act(async () =>
      [...document.querySelectorAll('button')]
        .find((b) => b.textContent === 'Competitor Gaps')!
        .click(),
    );
  };
  const pages = () =>
    [...container.querySelectorAll('[data-gap-page]')].map((el) => [
      el.getAttribute('data-gap-page')!.slice(-3),
      el.querySelector('[data-gap-status]')!.textContent,
    ]);
  const siteButton = () =>
    container.querySelector<HTMLButtonElement>('[data-gap-site="youtube.com"] button')!;
  const chip = (label: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) =>
      b.textContent!.startsWith(label),
    )!;

  it('opens a site to its pages, each linked to itself and saying if the brand is there', async () => {
    getCitationGapPages.mockReset().mockResolvedValue(PAGES);
    await open();
    expect(getCitationGapPages).not.toHaveBeenCalled();
    // No link to a site's home page: that isn't what AI cites.
    expect(container.querySelector('a[href="https://youtube.com"]')).toBeNull();
    await act(async () => siteButton().click());
    expect(getCitationGapPages).toHaveBeenCalledWith(
      'b1',
      expect.anything(),
      ['youtube.com'],
      'rival',
    );
    expect(pages()).toEqual([
      ['aaa', "You're missing"],
      ['bbb', 'Sometimes there'],
      ['ccc', "You're there"],
    ]);
    expect(container.querySelector('[data-gap-page] a')!.getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=aaa',
    );
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-gap-page] button[aria-expanded]')!.click(),
    );
    expect(container.textContent).toContain('best tool for teams');
    // Closed and opened again without a second read.
    await act(async () => siteButton().click());
    expect(pages()).toEqual([]);
    await act(async () => siteButton().click());
    expect(getCitationGapPages).toHaveBeenCalledTimes(1);
  });

  it("says when an answer gave only the site's address, and counts pages as pages", async () => {
    const bare = { ...gapPage('x', 2, 0), url: 'https://www.youtube.com/', title: 'Some video' };
    getCitationGapPages.mockReset().mockResolvedValue({
      pages: [gapPage('aaa', 4, 0), bare],
      totals: { missing: 9, sometimes: 0, present: 0 },
    });
    await open();
    await act(async () => siteButton().click());
    const rows = [...container.querySelectorAll('[data-gap-page]')].map((row) => row.textContent);
    expect(rows[0]).not.toContain('The answer gave only the site');
    expect(rows[1]).toContain('youtube.comThe answer gave only the site, not the page');
    expect(rows[1]).not.toContain('Some video');
    expect(container.textContent).toContain('First 2 of 9 pages');
  });

  it('says when the pages could not be read, and reads them again', async () => {
    getCitationGapPages.mockReset().mockRejectedValueOnce(new Error('timeout'));
    await open();
    await act(async () => siteButton().click());
    expect(container.textContent).toContain("Couldn't read the pages.");
    getCitationGapPages.mockResolvedValueOnce(PAGES);
    await act(async () =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry')!.click(),
    );
    expect(pages()).toHaveLength(3);
  });

  it('lists the pages of every site shown, filtered by whether the brand is there', async () => {
    getCitationGapPages.mockReset().mockResolvedValue(PAGES);
    await open();
    await act(async () =>
      container.querySelector<HTMLButtonElement>('[data-gap-rows="pages"]')!.click(),
    );
    expect(getCitationGapPages).toHaveBeenCalledWith(
      'b1',
      expect.anything(),
      ['youtube.com', 'forum.example'],
      'rival',
    );
    expect(pages()).toHaveLength(3);
    await act(async () => chip("You're missing").click());
    expect(pages()).toEqual([['aaa', "You're missing"]]);
    // All competitors reads for any of them.
    await act(async () => chip('All competitors').click());
    expect(getCitationGapPages).toHaveBeenLastCalledWith(
      'b1',
      expect.anything(),
      ['youtube.com'],
      null,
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
    await render('own', '&tab=summary');
    expect(getCitationsOverview).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ sourceScope: 'own' }),
    );
    // Brand: the brand's two domains, not all five.
    expect(card('Unique Domains')).toBe('Unique Domains27 unique URLs');
  });

  it('counts every domain on All', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all', '&tab=summary');
    expect(card('Unique Domains')).toBe('Unique Domains531 unique URLs');
  });

  it('counts the third-party domains on Third party', async () => {
    getCitationsOverview.mockResolvedValue(overview(12));
    await render('third_party', '&tab=summary');
    expect(card('Unique Domains')).toBe('Unique Domains212 unique URLs');
  });
});

describe('CitationsPage: Citation position (#3646)', () => {
  it("shows the site's average rank among sources, its change and each platform's", async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationPositionSummary.mockResolvedValue({
      avg: 2.3,
      previous: 3.1,
      delta: 0.8,
      answers: 12,
      platforms: [
        { platform: 'chatgpt-web', avg: 1.5, previous: null, delta: null, answers: 8 },
        { platform: 'gemini-web', avg: 4, previous: null, delta: null, answers: 4 },
      ],
    });
    await render('own', '&tab=summary');
    await act(async () => {});
    expect(getCitationPositionSummary).toHaveBeenCalledWith(
      'b1',
      expect.not.objectContaining({ sourceScope: expect.anything() }),
    );
    const text = card('Citation position');
    expect(text).toContain('#2.3');
    expect(text).toContain('0.8');
    expect(text).toContain('12 cited answers');
  });

  it('reads — when no answer cites the site', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationPositionSummary.mockResolvedValue(null);
    await render('all', '&tab=summary');
    expect(card('Citation position')).toContain('—');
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
    await render('own', '&tab=summary');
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

    getCitationGaps.mockResolvedValueOnce(noGaps);
    await act(async () => retry()!.click());
    expect(getCitationGaps).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('No competitor source data yet');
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
    // Each platform's mark is an image with its name, and every control and
    // header has a name a screen reader reads (#3452).
    expect(container.querySelector('[role="img"][aria-label="ChatGPT"]')).not.toBeNull();
    expect(prohibitedLabels(container)).toEqual([]);
    expect(unnamedControls(document.body)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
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

describe('CitationsPage: Export CSV', () => {
  const exportIcon = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label="Export CSV"]')!;

  it('is an icon named on hover, open on every tab', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all');
    const icon = exportIcon();
    // An icon: its name is its aria-label, which its tooltip repeats.
    expect(icon.textContent).toBe('');
    expect(icon.closest('[data-slot="header-icon-action"]')).not.toBeNull();
    expect(icon.disabled).toBe(false);
    expect(icon.hasAttribute('aria-describedby')).toBe(false);
  });
});

// Source Types left the card: Source classes above it holds the same shares
// (owner, 12 Dec 2026). Every tab left exports.
describe('CitationsPage: Top Sources tabs', () => {
  it('lists Domains, URLs, Competitor Gaps, Outreach list, YouTube, Social, Google vs AI and Change last', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all');
    const tabs = [...container.querySelectorAll<HTMLElement>('[role="tab"]')].map(
      (tab) => tab.textContent,
    );
    expect(tabs.slice(-6)).toEqual([
      messages.citations.page.tabGaps,
      messages.citations.page.tabOutreach,
      messages.citations.page.tabYoutube,
      messages.citations.page.tabSocial,
      messages.citations.googleVsAi.tab,
      messages.citations.change.tab,
    ]);
    expect(tabs.some((tab) => tab?.startsWith(messages.citations.tabDomains))).toBe(true);
    // The tabs wrap on a narrow card instead of running past its edge
    // (owner, 24 Dec 2026).
    const list = container.querySelector<HTMLElement>('[data-slot="source-tabs"]')!;
    expect(list.className).toContain('flex-wrap');
    expect(list.className).toContain('*:flex-none');
    expect(tabs.some((tab) => tab?.startsWith(messages.citations.tabUrls))).toBe(true);
    expect(tabs).not.toContain('Source Types');
  });
});

describe('CitationsPage: the open list, in the address', () => {
  it('opens the list the address names, and keeps the one picked there', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('third_party', '&list=domains');
    const tab = (name: RegExp) =>
      [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find((b) =>
        name.test(b.textContent ?? ''),
      )!;
    expect(tab(/^Domains/).getAttribute('aria-selected')).toBe('true');
    await act(async () => tab(/^Competitor Gaps/).click());
    expect(new URL(window.location.href).searchParams.get('list')).toBe('gaps');
    expect(new URL(window.location.href).searchParams.get('scope')).toBe('third_party');
    // The list the page opens on leaves the address clean.
    await act(async () => tab(/^URLs/).click());
    expect(new URL(window.location.href).searchParams.get('list')).toBeNull();
  });
});

// The redesign's first screen: compact filters ("Topic: All"), then a summary strip
// ending with Ask why in Chat, as on Visibility's Overview.
describe('CitationsPage: Sources and Summary', () => {
  const viewTab = (name: string) =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (b) => b.textContent === name,
    )!;

  it('opens on the sources table, and reads what only Summary shows once it opens', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all');
    expect(viewTab('Sources').getAttribute('aria-selected')).toBe('true');
    expect(container.textContent).toContain('Top Sources');
    expect(container.querySelector('[data-slot="source-classes"]')).toBeNull();
    expect(container.textContent).not.toContain('Unique Domains');
    expect(getCitationGaps).not.toHaveBeenCalled();
    expect(getCitationPositionSummary).not.toHaveBeenCalled();
    getCitationClassTrend.mockClear();

    await act(async () => viewTab('Summary').click());
    expect(container.querySelector('[data-slot="source-classes"]')).not.toBeNull();
    expect(container.textContent).toContain('Unique Domains');
    expect(container.textContent).not.toContain('Top Sources');
    expect(getCitationGaps).toHaveBeenCalledTimes(1);
    expect(getCitationPositionSummary).toHaveBeenCalledTimes(1);
    expect(getCitationClassTrend).toHaveBeenCalledTimes(1);
    // The view is kept in the address; Sources leaves it clean.
    expect(new URL(window.location.href).searchParams.get('tab')).toBe('summary');
    await act(async () => viewTab('Sources').click());
    expect(new URL(window.location.href).searchParams.get('tab')).toBeNull();
    // One read of the overview serves both.
    expect(getCitationsOverview).toHaveBeenCalledTimes(1);
  });
});

describe('CitationsPage: the filters and the summary strip', () => {
  const filter = (name: string) =>
    container.querySelector<HTMLElement>(`[data-slot$="-trigger"][aria-label="${name}"]`);
  const strip = () => container.querySelector<HTMLElement>('section[aria-label="Summary"]');
  const askWhy = () =>
    container.querySelector<HTMLButtonElement>('[data-action="citations.askWhy"]');
  const LINE =
    '40 citations across 10 tracked results · 5 domains · the most cited source is ' +
    'acme.example (40.0%)';

  async function renderWithPanel(panel: ChatPanelState | null) {
    window.history.replaceState(null, '', '/dashboard/citations');
    await act(async () => {
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <ChatPanelContext.Provider value={panel}>
            <CitationsPage />
          </ChatPanelContext.Provider>
        </NextIntlClientProvider>,
      );
    });
  }
  const panelOf = (open: boolean) =>
    ({ available: true, open, fill: vi.fn(), toggle: vi.fn() }) as unknown as ChatPanelState;

  it('are compact buttons named Topic, Prompt, Platform and Region, showing All', async () => {
    getTopics.mockResolvedValueOnce([{ id: 't1', name: 'Espresso' }]);
    getBrandPrompts.mockResolvedValueOnce([{ id: 'p1', text: 'Best espresso beans?' }]);
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all');
    const names = ['Topic', 'Prompt', 'Platform', 'Region'];
    for (const name of names) {
      const button = filter(name)!;
      expect(button, name).not.toBeNull();
      expect(button.textContent!.startsWith(`${name}:All`), name).toBe(true);
      expect(button.className).toContain('h-8');
    }
    // In that order, with no label above them.
    expect(
      [...container.querySelectorAll('[data-slot$="-trigger"][aria-label]')]
        .map((b) => b.getAttribute('aria-label'))
        .filter((name) => names.includes(name!)),
    ).toEqual(names);
    const labels = [...container.querySelectorAll('label')].map((l) => l.textContent);
    expect(labels).not.toContain('Platform');
    expect(labels).not.toContain('Prompt');
  });

  it('sums up the citations, the domains and the source cited most', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await renderWithPanel(null);
    expect(strip()!.textContent).toBe(LINE);
    // Under the filters, before the cards.
    expect(
      strip()!.compareDocumentPosition(container.querySelector('[data-slot="card"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // No Ask why where Chat's panel isn't.
    expect(askWhy()).toBeNull();
  });

  it('ends with Ask why in Chat, which opens Chat with the question and the line, unsent', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    const panel = panelOf(false);
    await renderWithPanel(panel);
    const button = askWhy()!;
    expect(button.textContent).toBe('Ask why in Chat');
    expect(strip()!.lastElementChild).toBe(button);
    await act(async () => button.click());
    expect(panel.fill).toHaveBeenCalledWith(`Why did our citations change? ${LINE}`);
    expect(panel.toggle).toHaveBeenCalledTimes(1);
  });

  it('sits on the dark goal card, as Mentions does, with no shining button', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await renderWithPanel(panelOf(false));
    expect(strip()!.hasAttribute('data-goal-card')).toBe(true);
    expect(strip()!.querySelectorAll('.glow-shine')).toHaveLength(0);
  });

  it('leaves an open panel open', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    const panel = panelOf(true);
    await renderWithPanel(panel);
    await act(async () => askWhy()!.click());
    expect(panel.fill).toHaveBeenCalledTimes(1);
    expect(panel.toggle).not.toHaveBeenCalled();
  });

  it('takes the domains and the top source within the source choice, as Unique Domains does', async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(7),
      rows: [
        { ...row('reddit.com', 'forum'), totalCitations: 30, usagePct: 70 },
        row('acme.example', 'you'),
        row('blog.acme.example', 'you'),
      ],
    });
    await render('own');
    expect(strip()!.textContent).toBe(
      '16 of 40 citations across 10 tracked results · 2 domains · the most cited source is ' +
        'acme.example (40.0%)',
    );
  });

  it("says the choice's citations over the URLs, as many as the rows add up to", async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(7),
      rows: [row('acme.example', 'you'), row('reddit.com', 'forum')],
      urlRows: [
        {
          url: 'https://acme.example/pricing',
          domain: 'acme.example',
          category: 'you',
          title: 'Pricing',
          models: ['gpt-5'],
          totalCitations: 8,
          resultsCiting: 3,
          usagePct: 30,
          articleType: null,
        },
      ],
    });
    await render('own');
    expect(container.querySelector('[data-slot="citations-total"]')?.textContent).toBe('8 total');
  });

  it('is left out while there are no citations', async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(0),
      rows: [],
      totals: { domains: 0, urls: 0, citations: 0, results: 0, avgCitationsPerResult: 0 },
    });
    await render('all');
    expect(strip()).toBeNull();
  });
});

describe('CitationsPage: the Domains and URLs search', () => {
  it('narrows the domains to those whose address has the search, and keeps it in the address', async () => {
    getCitationsOverview.mockResolvedValue(overview(0));
    await render('all', '&q=reddit');
    const input = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(input?.value).toBe('reddit');
    const domainsTab = [...container.querySelectorAll('[role="tab"]')].find((tab) =>
      tab.textContent?.startsWith('Domains'),
    );
    expect(domainsTab?.textContent).toBe('Domains (1)');
    expect(window.location.search).toContain('q=reddit');
    // The search narrows the tables only: the summary line still counts every domain.
    expect(container.querySelector('[data-slot="citations-summary"]')?.textContent).toContain(
      '5 domains',
    );
  });

  it('counts the matching URLs on the URLs tab while searching, all of them otherwise', async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(31),
      urlRows: [
        urlRow('https://reddit.com/r/coffee', 'reddit.com', 'forum'),
        urlRow('https://techcrunch.com/beans', 'techcrunch.com', 'editorial'),
      ],
    });
    await render('all', '&q=reddit');
    const tab = () =>
      [...container.querySelectorAll('[role="tab"]')].find((t) => t.textContent?.startsWith('URLs'))
        ?.textContent;
    expect(tab()).toBe('URLs (1)');
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(tab()).toBe('URLs (31)');
  });

  it('says when nothing matches, and clears the search', async () => {
    getCitationsOverview.mockResolvedValue(overview(0));
    await render('all', '&q=nowhere');
    expect(container.textContent).toContain('Nothing matches “nowhere”');
    const clear = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Clear search',
    );
    await act(async () => clear!.click());
    expect(container.textContent).not.toContain('Nothing matches');
    expect(window.location.search).not.toContain('q=');
  });
});

// Development plan, item 05: five classes over the eight source types, a click
// listing a class's sites, and the forums and review sites of every market.
describe('CitationsPage: Your pages (#4264, #4265)', () => {
  it('is read on Summary alone, with the shared filters, after Source classes', async () => {
    getCitationsOverview.mockResolvedValue(overview(9));
    getOwnCitedPages.mockClear().mockResolvedValue({
      answers: 12,
      pageCount: 1,
      pages: [],
      topThree: null,
      pairCount: 0,
      promptCount: 0,
      pairs: [],
    });
    await render('all');
    expect(getOwnCitedPages).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    root = createRoot(container);
    await render('all', '&tab=summary&region=us');
    expect(getOwnCitedPages).toHaveBeenLastCalledWith('b1', sharedFilters());
    const classes = container.querySelector('[data-slot="source-classes"]')!;
    const pages = container.querySelector('[data-slot="your-pages"]')!;
    expect(classes.compareDocumentPosition(pages)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    getOwnCitedPages.mockResolvedValue(null);
  });
});

describe('CitationsPage: Source classes', () => {
  const gaps = {
    ...noGaps,
    gapDomains: [
      {
        domain: 'techcrunch.com',
        category: 'editorial' as const,
        competitorAnswers: 3,
        competitors: ['Rival'],
        strength: 1,
      },
    ],
  };
  const classCard = (name: string) =>
    container.querySelector<HTMLButtonElement>(`button[data-source-class="${name}"]`)!;
  const selectedTab = () =>
    container.querySelector('[data-slot="source-tabs"] [role="tab"][aria-selected="true"]')
      ?.textContent ?? '';

  it("shows each class's share of the citations, a site on Competitor Gaps under Gap", async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockResolvedValue(gaps);
    await render('all', '&tab=summary');
    const section = container.querySelector('[data-slot="source-classes"]')!;
    expect(section.textContent).toContain('Source classes');
    expect(section.textContent).toContain('40 citations · 5 domains');
    expect(
      ['yours', 'earned', 'social', 'competitor', 'gap'].map(
        (name) => classCard(name).querySelector('.text-2xl')?.textContent,
      ),
    ).toEqual(['40%', '0%', '20%', '20%', '20%']);
    expect(classCard('yours').textContent).toContain('2 domains · 16 citations');
    // A class with no site has nothing to list.
    expect(classCard('earned').disabled).toBe(true);
  });

  it('draws the last 30 days by class, with the domains it classified, and how Yours moved', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockResolvedValue(gaps);
    const day = (d: string, yours: number) => ({
      day: d,
      yours,
      earned: 10 - yours,
      social: 0,
      competitor: 0,
      gap: 0,
    });
    getCitationClassTrend.mockResolvedValueOnce({
      dayTo: '2026-12-21',
      days: [day('2026-11-22', 2), day('2026-12-21', 5)],
    });
    await render('all', '&tab=summary');
    const [, , classes] = getCitationClassTrend.mock.calls.at(-1) as unknown as [
      string,
      unknown,
      Record<string, string[]>,
    ];
    expect(classes.gap).toEqual(['techcrunch.com']);
    const trend = container.querySelector('[data-slot="source-classes-trend"]')!;
    expect(trend.textContent).toContain('Who AI cites over time');
    expect(trend.querySelectorAll('[data-slot="source-classes-trend-day"]')).toHaveLength(30);
    expect(trend.querySelector('[data-slot="source-classes-trend-yours"]')?.textContent).toBe(
      'Yours 50%, was 20% in the first week',
    );
  });

  // The card emptied and filled again on every range, twice: the sources
  // under it jumped up and down (production, 26 Dec 2026).
  it('keeps the last classes and trend in place, dimmed, while a new range is read', async () => {
    const day = (d: string, yours: number) => ({
      day: d,
      yours,
      earned: 10 - yours,
      social: 0,
      competitor: 0,
      gap: 0,
    });
    const trendRead = { dayTo: '2026-12-21', days: [day('2026-12-21', 5)] };
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockResolvedValue(gaps);
    getCitationClassTrend.mockResolvedValueOnce(trendRead);
    await render('all', '&tab=summary');
    const content = () =>
      container.querySelector('[data-slot="source-classes"] [data-slot="card-content"]')!;
    const trend = () => container.querySelector('[data-slot="source-classes-trend"]');
    expect(content().getAttribute('aria-busy')).toBeNull();

    let gapsIn: (value: unknown) => void = () => {};
    getCitationGaps.mockReturnValueOnce(new Promise((resolve) => (gapsIn = resolve)));
    let trendIn: (value: unknown) => void = () => {};
    getCitationClassTrend.mockReturnValueOnce(new Promise((resolve) => (trendIn = resolve)));
    const range = [...container.querySelectorAll('button')].find((b) =>
      /^7\s?d/i.test(b.textContent ?? ''),
    )!;
    const trendReads = getCitationClassTrend.mock.calls.length;
    await act(async () => range.click());
    // No trend read yet: its sites are classed by the new range's gaps.
    expect(getCitationClassTrend).toHaveBeenCalledTimes(trendReads);
    // The overview is in, the gaps aren't: the last figures, dimmed.
    expect(classCard('gap').querySelector('.text-2xl')?.textContent).toBe('20%');
    expect(trend()).not.toBeNull();
    expect(content().getAttribute('aria-busy')).toBe('true');

    await act(async () => gapsIn(noGaps));
    expect(classCard('gap').querySelector('.text-2xl')?.textContent).toBe('0%');
    expect(trend()).not.toBeNull();
    expect(content().getAttribute('aria-busy')).toBe('true');

    await act(async () => trendIn(trendRead));
    expect(trend()).not.toBeNull();
    expect(content().getAttribute('aria-busy')).toBeNull();
  });

  it('leaves the trend out when it cannot be read', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockResolvedValue(gaps);
    await render('all', '&tab=summary');
    expect(container.querySelector('[data-slot="source-classes"]')).not.toBeNull();
    expect(container.querySelector('[data-slot="source-classes-trend"]')).toBeNull();
  });

  it('lists a class on Domains, in a scope that holds it, until it is cleared', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGaps.mockResolvedValue(gaps);
    await render('own', '&tab=summary');
    await act(async () => classCard('social').click());
    expect(getCitationsOverview).toHaveBeenLastCalledWith(
      'b1',
      expect.objectContaining({ sourceScope: 'all' }),
    );
    expect(selectedTab()).toBe('Domains (1)');
    const chip = container.querySelector<HTMLButtonElement>('button[data-class-filter="social"]')!;
    expect(chip.textContent).toBe('Class: Social');
    // The summary line still counts every domain.
    expect(container.querySelector('[data-slot="citations-summary"]')?.textContent).toContain(
      '5 domains',
    );

    await act(async () => chip.click());
    expect(selectedTab()).toBe('Domains (5)');
    expect(container.querySelector('button[data-class-filter]')).toBeNull();
  });

  it('opens Competitor Gaps for Gap', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockResolvedValue(gaps);
    await render('all', '&tab=summary');
    await act(async () => classCard('gap').click());
    expect(selectedTab()).toBe('Competitor Gaps');
    expect(
      container.querySelector('[aria-label="Competitor Gaps"] [aria-pressed="true"]')!.textContent,
    ).toBe('All competitors');
    // Its own sites: those never cited where the brand is.
    expect(
      [...container.querySelectorAll('[data-gap-site]')].map((el) =>
        el.getAttribute('data-gap-site'),
      ),
    ).toEqual(['techcrunch.com']);
    expect(container.textContent).toContain('techcrunch.com');
  });

  it('says when the gaps it needs could not be read, and reads them again', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    getCitationGaps.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all', '&tab=summary');
    const section = () => container.querySelector('[data-slot="source-classes"]')!;
    expect(section().textContent).toContain("Couldn't read the competitor gaps the classes need.");
    const again = [...section().querySelectorAll('button')].find(
      (b) => b.textContent === 'Try again',
    )!;
    await act(async () => again.click());
    expect(getCitationGaps).toHaveBeenCalledTimes(2);
    expect(classCard('yours')).not.toBeNull();
  });

  it('lists the forums and review sites of the markets answered from, with their citations', async () => {
    getCitationsOverview.mockResolvedValue({
      ...overview(31),
      rows: [...overview(31).rows, row('eksisozluk.com', 'forum')],
      availableRegions: ['TR'],
    });
    await render('all', '&tab=summary');
    const market = container.querySelector('[data-slot="market-ugc"] [data-market="tr"]')!;
    const sites = [...market.querySelectorAll('li')].map((li) => li.textContent);
    expect(sites).toEqual([
      'eksisozluk.comForum8 citations',
      'forum.donanimhaber.comForumNot cited',
      'kizlarsoruyor.comForumNot cited',
      'sikayetvar.comReview siteNot cited',
    ]);
  });

  it('shows no market card for a brand answered from nowhere it has a list for', async () => {
    getCitationsOverview.mockResolvedValue(overview(31));
    await render('all', '&tab=summary');
    expect(container.querySelector('[data-slot="market-ugc"]')).toBeNull();
  });
});

/**
 * Citations › Outreach list (growth plan items 13–14): read only once its tab
 * opens, with Competitor Gaps' filters; a failed read says so with Retry; and
 * Export CSV downloads every site with its pages' addresses.
 */
describe('CitationsPage: Outreach list', () => {
  const tab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'Outreach list',
    )!;
  const retry = () =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === 'Retry');

  it('is read when its tab opens, with the gaps filters, and lists the sites', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationOutreach).not.toHaveBeenCalled();

    await act(async () => tab().click());
    expect(getCitationOutreach).toHaveBeenCalledTimes(1);
    expect(getCitationOutreach).toHaveBeenCalledWith('b1', sharedFilters());
    const row = container.querySelector('[data-outreach-domain="reviews.example"]')!;
    expect(row.textContent).toContain('Best tools');
    expect(row.textContent).toContain('best tool for teams');
    expect(container.textContent).toContain('Top 1 of 3 sites');
    expect(row.textContent).toContain('6 answers with you');
    // Never with you leaves out a site that is also cited beside the brand.
    const never = [...container.querySelectorAll('button')].find((b) =>
      b.textContent!.startsWith('Never with you'),
    )!;
    await act(async () => never.click());
    expect(container.querySelector('[data-outreach-domain]')).toBeNull();
    // Only Domains and URLs follow the source buttons.
    const scope = `[role="group"][aria-label="${messages.common.sources}"]`;
    expect(container.querySelector(scope)).toBeNull();
  });

  it('says a failed read with Retry, and reads it again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationOutreach.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain("Couldn't load the outreach list");

    await act(async () => retry()!.click());
    expect(getCitationOutreach).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-outreach-domain="reviews.example"]')).not.toBeNull();
    expect(retry()).toBeUndefined();
  });

  it("downloads every site with its pages' addresses and its prompts", async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    let blob: Blob | null = null;
    const saved: Array<{ name: string; blob: Blob }> = [];
    const created = URL.createObjectURL;
    const revoked = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), 'blob:outreach'));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, blob: blob! });
    });
    try {
      await render('all');
      await act(async () => tab().click());
      const icon = container.querySelector<HTMLButtonElement>('button[aria-label="Export CSV"]')!;
      expect(icon.disabled).toBe(false);
      await act(async () => icon.click());

      expect(saved).toHaveLength(1);
      expect(saved[0].name).toMatch(/^acme_citations_outreach_\d{4}-\d{2}-\d{2}\.csv$/);
      const text = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.readAsText(saved[0].blob);
      });
      expect(text).toBe(
        [
          'domain,category,answers,answers_with_you,last_seen,competitors,page_count,page_urls,prompt_count,prompts,favorite',
          'reviews.example,review,4,6,2026-10-19,Rival; Other Rival,2,' +
            '"https://reviews.example/best-tools\nhttps://reviews.example/compare",1,best tool for teams,',
        ].join('\n'),
      );
      expect(text).not.toMatch(/e-?mail|contact/i);
    } finally {
      click.mockRestore();
      URL.createObjectURL = created;
      URL.revokeObjectURL = revoked;
    }
  });
});

/**
 * Citations › YouTube (#3535): read only once its tab opens, with Competitor
 * Gaps' filters; a video's prompts are read when its row is shown; a failed
 * read says so with Retry.
 */
describe('CitationsPage: YouTube', () => {
  const tab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'YouTube',
    )!;
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);

  it('is read when its tab opens, and lists the videos with their prompts on Show', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationYoutube).not.toHaveBeenCalled();

    await act(async () => tab().click());
    expect(getCitationYoutube).toHaveBeenCalledTimes(1);
    expect(getCitationYoutube).toHaveBeenCalledWith('b1', sharedFilters());
    const row = container.querySelector(`[data-youtube-video="${VIDEO}"]`)!;
    expect(row.textContent).toContain('Running shoe guide');
    expect(row.textContent).toContain('2 addresses');
    expect(container.textContent).toContain('1 video and 1 other page cited');
    expect(getCitationYoutubePrompts).not.toHaveBeenCalled();

    await act(async () => button('Show')!.click());
    expect(getCitationYoutubePrompts).toHaveBeenCalledWith('b1', VIDEO, sharedFilters());
    expect(container.textContent).toContain('how to pick running shoes');
    expect(container.textContent).toContain('3 answers');

    // Hidden and shown again: read once.
    await act(async () => button('Hide')!.click());
    await act(async () => button('Show')!.click());
    expect(getCitationYoutubePrompts).toHaveBeenCalledTimes(1);

    await act(async () => button('Channels & pages')!.click());
    expect(container.textContent).toContain('@acme');
    expect(unnamedControls(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
  });

  it('marks a video as ours, splits Ours and Others, and counts our channel', async () => {
    const OTHER = 'aaaaaaaaaaa';
    const CHANNEL_VIDEO = 'bbbbbbbbbbb';
    const base = youtubeList.videos[0];
    getCitationYoutube.mockResolvedValue({
      ...youtubeList,
      videos: [
        base,
        {
          ...base,
          videoId: OTHER,
          url: `https://www.youtube.com/watch?v=${OTHER}`,
          title: 'Rival review',
          citations: 5,
          urls: [`https://youtu.be/${OTHER}`],
        },
        {
          ...base,
          videoId: CHANNEL_VIDEO,
          url: `https://www.youtube.com/watch?v=${CHANNEL_VIDEO}`,
          title: 'Acme unboxing',
          citations: 3,
          urls: [`https://www.youtube.com/watch?v=${CHANNEL_VIDEO}&ab_channel=Acme`],
        },
      ],
    });
    getYoutubeOwnMarks.mockResolvedValue({
      handles: ['@acme', '@acmetr'],
      videoIds: [],
      canEdit: true,
    });
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    await act(async () => tab().click());
    expect(getYoutubeOwnMarks).toHaveBeenCalledWith('b1');
    const rowOf = (id: string) => container.querySelector(`[data-youtube-video="${id}"]`);
    const ids = () =>
      [...container.querySelectorAll<HTMLElement>('[data-youtube-video]')].map(
        (el) => el.dataset.youtubeVideo,
      );

    // The channel's video is ours by its address, with no mark to take off.
    expect(rowOf(CHANNEL_VIDEO)!.textContent).toContain('Ours');
    expect(rowOf(CHANNEL_VIDEO)!.querySelector('[data-youtube-mark]')).toBeNull();
    expect(container.querySelector('[data-youtube-sides]')!.textContent).toContain(
      '1 video · 3 citations',
    );
    expect(container.textContent).toContain('Channels: @acme, @acmetr');

    // Several channels: Edit lists them, adds one and removes one.
    await act(async () => button('Edit')!.click());
    const panel = document.body;
    const input = panel.querySelector<HTMLInputElement>(
      'input[aria-label="YouTube channel handle"]',
    )!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(input, '@AcmeDE');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () =>
      [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Add')!.click(),
    );
    expect(addYoutubeChannel).toHaveBeenCalledWith({ brandId: 'b1', handle: '@AcmeDE' });
    expect(container.textContent).toContain('Channels: @acme, @acmede, @acmetr');
    await act(async () =>
      panel.querySelector<HTMLButtonElement>('button[aria-label="Remove @acmetr"]')!.click(),
    );
    expect(removeYoutubeChannel).toHaveBeenCalledWith({ brandId: 'b1', handle: '@acmetr' });
    expect(container.textContent).toContain('Channels: @acme, @acmede');
    expect(container.textContent).not.toContain('@acmetr');

    await act(async () =>
      rowOf(VIDEO)!.querySelector<HTMLButtonElement>('[data-youtube-mark]')!.click(),
    );
    expect(setYoutubeVideoOwn).toHaveBeenCalledWith({ brandId: 'b1', videoId: VIDEO, own: true });
    expect(rowOf(VIDEO)!.textContent).toContain('Unmark');

    await act(async () => button('Ours')!.click());
    expect(ids()).toEqual([VIDEO, CHANNEL_VIDEO]);
    await act(async () => button('Others')!.click());
    expect(ids()).toEqual([OTHER]);

    await act(async () => button('Channels & pages')!.click());
    expect(container.textContent).toContain('Nothing from other channels for these filters');
    await act(async () => button('Ours')!.click());
    expect(container.textContent).toContain('@acme');
    expect(unnamedControls(container)).toEqual([]);
  });

  it('shows no mark buttons to a member who cannot edit', async () => {
    getYoutubeOwnMarks.mockResolvedValue({ handles: [], videoIds: [VIDEO], canEdit: false });
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    await act(async () => tab().click());
    const row = container.querySelector(`[data-youtube-video="${VIDEO}"]`)!;
    expect(row.textContent).toContain('Ours');
    expect(container.querySelector('[data-youtube-mark]')).toBeNull();
    expect(container.textContent).not.toContain('Add your channel');
  });

  it('says a failed read with Retry, and reads it again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationYoutube.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain("Couldn't load the YouTube citations");

    await act(async () => button('Retry')!.click());
    expect(getCitationYoutube).toHaveBeenCalledTimes(2);
    expect(container.querySelector(`[data-youtube-video="${VIDEO}"]`)).not.toBeNull();
  });
});

/**
 * Citations › Change (#3648): Rising first, Falling beside it, each read only
 * once it opens, with the tab's filters; Yours and Competitors narrow the list; a failed read says so with
 * Retry.
 */
describe('CitationsPage: Change', () => {
  const tab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'Change',
    )!;
  const openFalling = async () => {
    await act(async () => tab().click());
    await act(async () => button('Falling')!.click());
  };
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  const rows = () =>
    [...container.querySelectorAll<HTMLElement>('[data-decay-page]')].map(
      (el) => el.dataset.decayPage,
    );

  it('opens on the pages that gained citations, whose pages stays in Falling', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationRise).not.toHaveBeenCalled();

    await act(async () => tab().click());
    expect(getCitationRise).toHaveBeenCalledWith('b1', sharedFilters());
    expect(getCitationDecay).not.toHaveBeenCalled();
    const rising = [...container.querySelectorAll<HTMLElement>('[data-rise-page]')];
    expect(rising.map((el) => el.dataset.risePage)).toEqual([
      'https://northpeak.com/blog/laces',
      'https://acme.com/guides/insoles',
    ]);
    expect(rising[0].textContent).toContain('+23');
    expect(rising[0].textContent).toContain('3.3×');
    expect(rising[1].textContent).toContain('New');
    expect(rising[1].textContent).toContain('first time');
    expect(container.textContent).toContain('2 pages gained citations · 1 yours');
    expect(unnamedControls(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);

    await act(async () => button('Yours')!.click());
    expect(container.querySelectorAll('[data-rise-page]')).toHaveLength(1);
    await act(async () => button('Falling')!.click());
    expect(rows()).toEqual([DECAY_URL]);
  });

  it("opens a rising page's details: where it rose, over the weeks the list compared", async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    await act(async () => tab().click());
    const row = container.querySelector<HTMLElement>('[data-rise-page]')!;
    await act(async () => row.click());
    expect(getCitationRiseDetail).toHaveBeenCalledWith('b1', [9], riseWeeks, sharedFilters());
    const drawer = document.body.querySelector<HTMLElement>('[data-rise-where]')!;
    expect(drawer.textContent).toContain('Where it rose');
    expect(drawer.textContent).toContain('1 prompt · 1 platform');
    expect(drawer.textContent).toContain('best boot laces');
    expect(drawer.textContent).toContain('2 → 11');
  });

  it('says a failed read of the rising pages with Retry, and reads them again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationRise.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain("Couldn't load the rising pages");
    await act(async () => button('Retry')!.click());
    expect(getCitationRise).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('[data-rise-page]')).toHaveLength(2);
  });

  it('reads Falling when it opens, and lists the pages that lost citations', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationDecay).not.toHaveBeenCalled();

    await openFalling();
    expect(getCitationDecay).toHaveBeenCalledTimes(1);
    expect(getCitationDecay).toHaveBeenCalledWith('b1', sharedFilters());
    expect(rows()).toEqual([DECAY_URL, 'https://northpeak.com/blog/tents']);
    const row = container.querySelector(`[data-decay-page="${DECAY_URL}"]`)!;
    expect(row.textContent).toContain('How to waterproof boots');
    expect(row.textContent).toContain('Stopped');
    expect(row.textContent).toContain('−100%');
    expect(container.textContent).toContain('2 pages lost citations');
    expect(container.textContent).toContain('Northpeak');

    await act(async () => button('Yours')!.click());
    expect(rows()).toEqual([DECAY_URL]);
    await act(async () => button('Competitors')!.click());
    expect(rows()).toEqual(['https://northpeak.com/blog/tents']);
    expect(unnamedControls(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
  });

  it("opens a page's details on its row: where it stopped, and what is cited there now", async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    await openFalling();
    expect(getCitationDecayDetail).not.toHaveBeenCalled();

    const row = container.querySelector<HTMLElement>(`[data-decay-page="${DECAY_URL}"]`)!;
    await act(async () => row.click());
    expect(getCitationDecayDetail).toHaveBeenCalledWith('b1', DECAY_URL, sharedFilters(), [7, 8]);
    const drawer = document.body.querySelector<HTMLElement>('[data-decay-where]')!;
    expect(drawer.textContent).toContain('Where it stopped');
    expect(drawer.textContent).toContain('2 prompts · 2 platforms · still cited on 1');
    expect(drawer.textContent).toContain('how to waterproof leather boots');
    expect(drawer.textContent).toContain('6 → 0');
    expect(drawer.textContent).toContain('northpeak.com/blog/boot-care');
    expect(drawer.textContent).toContain('Northpeak');
    expect(drawer.textContent).toContain('Still cited');
    // The page's details are a picture of their own, beside the Sources card's.
    expect(
      drawer.closest('[data-card]')!.querySelectorAll('[data-action="card.saveImage"]'),
    ).toHaveLength(1);
  });

  it('says why when the rule cannot judge', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationDecay.mockResolvedValue({
      ...decayList,
      status: 'notEnoughDays',
      pages: [],
      totals: { pages: 0, yours: 0, lostPerWeek: 0 },
    });
    await render('all');
    await openFalling();
    expect(container.textContent).toContain('Not enough tracking days yet');
  });

  it('says a failed read with Retry, and reads it again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationDecay.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await openFalling();
    expect(container.textContent).toContain("Couldn't load the citation decay");

    await act(async () => button('Retry')!.click());
    expect(getCitationDecay).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(2);
  });
});

/**
 * Citations › Google vs AI (#3481): read only once its tab opens, with the
 * other tabs' filters; Google only first; the views narrow the list; without
 * Search Console it says so and offers Connect.
 */
describe('CitationsPage: Google vs AI', () => {
  const tab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'Google vs AI',
    )!;
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);
  const rows = () =>
    [...container.querySelectorAll<HTMLElement>('[data-google-vs-ai-page]')].map(
      (el) => el.dataset.googleVsAiPage,
    );

  it('is read when its tab opens, and lists Google-only pages first', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationGoogleVsAi).not.toHaveBeenCalled();

    await act(async () => tab().click());
    expect(getCitationGoogleVsAi).toHaveBeenCalledTimes(1);
    expect(getCitationGoogleVsAi.mock.lastCall![0]).toBe('b1');
    expect(rows()).toEqual(['/boots', '/ratings', '/guide']);
    const boots = container.querySelector('[data-google-vs-ai-page="/boots"]')!;
    expect(boots.textContent).toContain('3.1');
    expect(boots.textContent).toContain('2,140 clicks');
    expect(boots.textContent).toContain('Not cited');
    expect(boots.textContent).toContain('Google only');
    expect(boots.textContent).toContain('Optimize');
    const ratings = container.querySelector('[data-google-vs-ai-page="/ratings"]')!;
    expect(ratings.textContent).toContain('Not in Search Console');
    expect(ratings.textContent).toContain('in 20 answers · 3 platforms');
    expect(container.textContent).toContain(
      "1 page ranks on Google's first page and brought 2,140 clicks in 28 days",
    );
    expect(container.textContent).toContain(
      '3 pages · 1 Google only · 1 AI only · 1 strong on both',
    );

    await act(async () => button('AI only')!.click());
    expect(rows()).toEqual(['/ratings']);
    await act(async () => button('All pages')!.click());
    await act(async () => button('Show them')!.click());
    expect(rows()).toEqual(['/boots']);
    expect(unnamedControls(container)).toEqual([]);
  });

  it('says Search Console is not connected, with Connect', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGoogleVsAi.mockResolvedValue({
      ...googleVsAiList,
      status: 'notConnected',
      window: null,
      pages: [],
    });
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain('Connect Search Console to compare Google and AI');
    const connect = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Connect');
    expect(connect?.getAttribute('href')).toBe(
      '/dashboard/settings/integrations#google-search-console',
    );
  });

  it('says a failed read with Retry, and reads it again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationGoogleVsAi.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain("Couldn't load Google vs AI");

    await act(async () => button('Retry')!.click());
    expect(getCitationGoogleVsAi).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(3);
  });
});

/**
 * Citations › Social (#3647): read only once its tab opens, with Competitor
 * Gaps' filters and the cited channels' domains from the overview; a post's
 * prompts when shown; Reddit's community shares when Communities opens.
 */
describe('CitationsPage: Social', () => {
  const tab = () =>
    [...container.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (el) => el.textContent === 'Social',
    )!;
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label);

  it('is read when its tab opens, and lists the channels, posts and communities', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    await render('all');
    expect(getCitationSocial).not.toHaveBeenCalled();

    await act(async () => tab().click());
    expect(getCitationSocial).toHaveBeenCalledTimes(1);
    expect(getCitationSocial).toHaveBeenCalledWith('b1', sharedFilters(), {
      reddit: ['reddit.com'],
    });
    const channel = container.querySelector('[data-social-channel="reddit"]')!;
    expect(channel.textContent).toContain('Reddit');
    expect(channel.textContent).toContain('▲ 100%');
    expect(channel.textContent).toContain('25%');
    expect(container.textContent).toContain('8 citations from 1 channel');
    expect(unnamedControls(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);

    await act(async () =>
      container.querySelector<HTMLElement>('[aria-label="Open Reddit"]')!.click(),
    );
    const post = container.querySelector('[data-social-post="reddit:abc123"]')!;
    expect(post.textContent).toContain('Acme vs Rival for marathons?');
    expect(post.textContent).toContain('Named in title');
    expect(post.textContent).toContain('2 addresses');
    expect(getCitationSocialPrompts).not.toHaveBeenCalled();

    await act(async () => button('Show')!.click());
    expect(getCitationSocialPrompts).toHaveBeenCalledWith(
      'b1',
      [THREAD, 'https://redd.it/abc123'],
      sharedFilters(),
    );
    expect(container.textContent).toContain('best marathon shoes');
    expect(container.textContent).toContain('Named you in 1');

    expect(getCitationRedditCommunities).not.toHaveBeenCalled();
    await act(async () => button('Communities')!.click());
    expect(getCitationRedditCommunities).toHaveBeenCalledWith('b1', sharedFilters(), [
      'reddit.com',
    ]);
    const community = container.querySelector('[data-reddit-community="running"]')!;
    expect(community.textContent).toContain('r/running');
    expect(community.textContent).toContain('New');
    expect(community.textContent).toContain('25%');
    expect(unnamedControls(container)).toEqual([]);
    expect(emptyHeaders(container)).toEqual([]);
  });

  it('says a failed read with Retry, and reads it again', async () => {
    getCitationsOverview.mockResolvedValue(overview(7));
    getCitationSocial.mockRejectedValueOnce(new Error('statement timeout'));
    await render('all');
    await act(async () => tab().click());
    expect(container.textContent).toContain("Couldn't load the social citations");

    await act(async () => button('Retry')!.click());
    expect(getCitationSocial).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-social-channel="reddit"]')).not.toBeNull();
  });
});
