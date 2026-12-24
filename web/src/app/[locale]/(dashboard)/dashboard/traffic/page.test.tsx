import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * AI Traffic's tabs (the redesign: the long page split under its header):
 * Overview, Pages, Revenue ledger, Google Search, AI bots and Visits, the one
 * shown in the address (`?tab=`), Overview by default. Every section is on
 * exactly one tab, and only the open tab's are drawn. The range and Export,
 * an icon named on hover with both formats, sit on the tabs' row.
 */

const reads = vi.hoisted(() => ({
  getTrafficSummary: vi.fn(),
  getTrafficTrend: vi.fn(),
  getTrafficLogs: vi.fn(),
  getTrafficSources: vi.fn(),
}));
vi.mock('@/lib/traffic-reads', () => reads);

const brand = vi.hoisted(() => ({
  id: 'b1',
  name: 'Acme',
  slug: 'acme',
  domains: [{ domain: 'acme.com', isPrimary: true }],
  trackingCode: 'tc_1',
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (select: (state: unknown) => unknown) => select({ getActiveBrand: () => brand }),
}));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: true }) }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/chat/panel/ask-about-this', () => ({ AskAboutThis: () => null }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: vi.fn(),
}));
vi.mock('next/dynamic', () => ({ default: () => () => <div>CHART</div> }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// The sections read for themselves; here each says only that it is drawn.
const stub = (name: string) => {
  function Section() {
    return <div data-section={name}>{name}</div>;
  }
  return Section;
};
vi.mock('./_sources-strip', () => ({ SourcesStrip: stub('SourcesStrip') }));
vi.mock('./_snippet-code', () => ({
  SnippetBanner: stub('SnippetBanner'),
  SnippetDialog: stub('SnippetDialog'),
}));
vi.mock('./_use-first-snippet-check', () => ({ useFirstSnippetCheck: () => false }));
vi.mock('./_kpis', () => ({ TrafficKpis: stub('TrafficKpis') }));
vi.mock('./_google-trend', () => ({ GoogleTrendView: stub('GoogleTrendView') }));
vi.mock('./_pages-card', () => ({ PagesCard: stub('PagesCard') }));
vi.mock('./_revenue-ledger', () => ({ RevenueLedgerSection: stub('RevenueLedgerSection') }));
vi.mock('./_ledger-setup', () => ({
  LedgerSetupMenu: () => <button type="button" data-slot="ledger-setup-menu" />,
}));
vi.mock('./_use-ledger-setup-hidden', () => ({
  useLedgerSetupHidden: () => ({ hidden: false, hide: () => {}, show: () => {} }),
}));
vi.mock('./_change-revenue', () => ({ ChangeRevenueCard: stub('ChangeRevenueCard') }));
vi.mock('./_conversions', () => ({ ConversionsSection: stub('ConversionsSection') }));
vi.mock('./_ai-pipeline', () => ({ AiPipelineSection: stub('AiPipelineSection') }));
vi.mock('./_survey-card', () => ({ SurveyCard: stub('SurveyCard') }));
vi.mock('./_google-section', () => ({ GoogleSection: stub('GoogleSection') }));
vi.mock('./_bots-report', () => ({ BotsReportSection: stub('BotsReportSection') }));
vi.mock('./_source-gate', () => ({ NeedsTag: () => null }));

const { default: TrafficPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const now = new Date().toISOString();
const connected = { configured: true, connected: true, mapped: true, lastDataAt: now };
const summary = (visits: number) => ({
  totalVisits: visits,
  totalVisitsPrev: 0,
  totalPageviews: visits,
  analyticsDays: [],
  hasPreviousPeriod: true,
  platformBreakdown: visits
    ? [{ platform: 'chatgpt', visits, visitsPrev: 0, analytics: null, surfaces: [] }]
    : [],
  topPages: visits
    ? [{ url: 'https://acme.com/pricing', visits, visitsPrev: 0, citations: 3 }]
    : [],
  hasAnyData: visits > 0,
});
const log = {
  id: 'v1',
  brandId: 'b1',
  url: 'https://acme.com/pricing',
  referrer: null,
  sourcePlatform: 'chatgpt',
  country: 'DE',
  language: null,
  screen: null,
  createdAt: now,
  pageviews: 1,
};

async function render(path = '/dashboard/traffic') {
  window.history.replaceState(null, '', path);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TrafficPage />
      </NextIntlClientProvider>,
    );
  });
  // The reads land, and the range gate checks a turn later.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

const tabs = () =>
  [...container.querySelectorAll<HTMLElement>('[role="tab"][data-tab]')].map((tab) => [
    tab.textContent,
    tab.getAttribute('aria-selected'),
  ]);
const tab = (name: string) =>
  [...container.querySelectorAll<HTMLElement>('[role="tab"][data-tab]')].find(
    (el) => el.textContent === name,
  )!;
const panel = () => container.querySelector<HTMLElement>('[role="tabpanel"][data-tab-panel]')!;
const sections = () =>
  [...container.querySelectorAll<HTMLElement>('[data-section]')]
    .map((el) => el.dataset.section ?? '')
    .filter((name) => name !== 'SnippetDialog');
const texts = () => panel().textContent ?? '';

beforeEach(() => {
  reads.getTrafficSummary.mockReset().mockResolvedValue(summary(12));
  reads.getTrafficTrend.mockReset().mockResolvedValue([]);
  reads.getTrafficLogs.mockReset().mockResolvedValue({ logs: [log], total: 1, pageviews: 1 });
  reads.getTrafficSources.mockReset().mockResolvedValue({
    snippetLastVisitAt: now,
    snippetFoundAt: now,
    snippetCheckedAt: now,
    ga: connected,
    gsc: connected,
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
  window.history.replaceState(null, '', '/');
});

describe('AI Traffic’s tabs', () => {
  it('open on Overview, with the six tabs, when the address names none', async () => {
    await render();
    expect(tabs()).toEqual([
      ['Overview', 'true'],
      ['Pages', 'false'],
      ['Revenue ledger', 'false'],
      ['Google Search', 'false'],
      ['AI bots', 'false'],
      ['Visits', 'false'],
    ]);
    expect(panel().dataset.tabPanel).toBe('overview');
    // The header keeps the title and the site.
    expect(container.querySelector('h1')?.textContent).toBe('AI Traffic & Revenue');
    expect(container.textContent).toContain('acme.com · AI-referred visits to your website');
  });

  it('show each section on exactly one tab, and only the open tab’s', async () => {
    const expected: Record<string, string[]> = {
      Overview: ['SourcesStrip', 'TrafficKpis'],
      Pages: ['PagesCard'],
      'Revenue ledger': [
        'RevenueLedgerSection',
        'ChangeRevenueCard',
        'ConversionsSection',
        'AiPipelineSection',
        'SurveyCard',
      ],
      'Google Search': ['GoogleSection'],
      'AI bots': ['BotsReportSection'],
      Visits: [],
    };
    await render();
    const seen = new Map<string, string>();
    for (const [name, wanted] of Object.entries(expected)) {
      await act(async () => tab(name).click());
      expect(sections(), name).toEqual(wanted);
      for (const section of sections()) {
        expect(seen.get(section), section).toBeUndefined();
        seen.set(section, name);
      }
    }
    // The tables the page draws itself, each on its tab.
    await act(async () => tab('Overview').click());
    expect(texts()).toContain('Referrals by Platform');
    expect(texts()).toContain('Platform Breakdown');
    expect(texts()).not.toContain('Top Landing Pages');
    expect(texts()).not.toContain('Recent AI Referral Visits');
    await act(async () => tab('Pages').click());
    expect(texts()).toContain('Top Landing Pages');
    expect(texts()).toContain('https://acme.com/pricing');
    await act(async () => tab('Visits').click());
    expect(texts()).toContain('Recent AI Referral Visits');
    // Its search is a small button that opens the field (owner, 22 Dec 2026).
    expect(container.querySelector('button[aria-label="Search by URL or path"]')).not.toBeNull();
    expect(texts()).not.toContain('Referrals by Platform');
  });

  it('keep the tab in the address, and Overview out of it', async () => {
    await render();
    await act(async () => tab('AI bots').click());
    expect(window.location.search).toBe('?tab=bots');
    expect(sections()).toEqual(['BotsReportSection']);
    await act(async () => tab('Overview').click());
    expect(window.location.search).toBe('');
  });

  it('open the tab the address names, or a section’s anchor’s', async () => {
    await render('/dashboard/traffic?tab=conversions');
    expect(panel().dataset.tabPanel).toBe('conversions');
    expect(sections()).toEqual([
      'RevenueLedgerSection',
      'ChangeRevenueCard',
      'ConversionsSection',
      'AiPipelineSection',
      'SurveyCard',
    ]);
    // Only the open tab's sections are drawn: the others' reads wait for them.
    expect(sections()).not.toContain('PagesCard');

    act(() => root.unmount());
    root = createRoot(container);
    await render('/dashboard/traffic#google-search-console-title');
    expect(panel().dataset.tabPanel).toBe('google');
  });

  it('say there are no visits on Visits, as Overview does, for a range without any', async () => {
    reads.getTrafficSummary.mockResolvedValue(summary(0));
    reads.getTrafficLogs.mockResolvedValue({ logs: [], total: 0, pageviews: 0 });
    await render('/dashboard/traffic?tab=visits');
    expect(texts()).toContain(messages.traffic.noDataTitle);
    // Pages still shows its card, which reads Analytics and the sitemap too.
    await act(async () => tab('Pages').click());
    expect(sections()).toEqual(['PagesCard']);
    expect(texts()).not.toContain('Top Landing Pages');
  });
});

describe('the tabs’ row', () => {
  it('holds the range for every tab, and Export, an icon named on hover with both formats', async () => {
    await render('/dashboard/traffic?tab=pages');
    const row = container.querySelector('[data-slot="traffic-actions"]')!;
    expect(row.querySelector('[role="group"][aria-label="Date Range"]')).not.toBeNull();
    const exportIcon = row.querySelector<HTMLButtonElement>('button[aria-label="Export"]')!;
    expect(exportIcon.textContent).toBe('');

    const span = exportIcon.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
    await act(async () => {
      span.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      span.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      span.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(document.querySelector('[data-slot="tooltip-content"]')?.textContent).toBe('Export');

    await act(async () => exportIcon.click());
    expect(
      [...document.body.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ).toEqual(['Excel (.xlsx)Whole page, one sheet per section', 'CSV (.zip)One CSV per section']);
  });

  it('holds the Revenue ledger’s … menu on its tab only', async () => {
    await render('/dashboard/traffic?tab=conversions');
    const row = () => container.querySelector('[data-slot="traffic-actions"]')!;
    expect(row().querySelector('[data-slot="ledger-setup-menu"]')).not.toBeNull();
    await act(async () => tab('Pages').click());
    expect(row().querySelector('[data-slot="ledger-setup-menu"]')).toBeNull();
  });

  it('titles the trend chart from the messages, for the range picked (2026-11-30)', async () => {
    await render();
    const sevenDays = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === '7d',
    )!;
    await act(async () => sevenDays.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(container.textContent).toContain(messages.traffic.trend.titles['7d']);
    expect(container.textContent).toContain('AI Referral Trend — Last 7 Days');
    // The page keeps the range picked; the next test starts from the default.
    window.localStorage.clear();
  });

  it('reads a new range for the tab open, which stays open', async () => {
    await render('/dashboard/traffic?tab=visits');
    const sevenDays = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent === '7d',
    )!;
    const before = reads.getTrafficLogs.mock.calls.length;
    await act(async () => sevenDays.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(reads.getTrafficLogs.mock.calls.length).toBeGreaterThan(before);
    expect(panel().dataset.tabPanel).toBe('visits');
    expect(window.location.search).toBe('?tab=visits');
  });
});
