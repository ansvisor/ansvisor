import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

/**
 * The Site Audit page, as the redesign's mockup lays it out: Overview ·
 * Pages · Issues tabs (each in the address), the range and the settings on
 * the tab row's right, the URL field with Run audit, the status strip, the
 * cards, Score over time and Category breakdown. Pages and Issues keep every
 * list and action they had. On a read-only workspace (plan not active) Run
 * audit, by its button or Enter in the address, opens the upgrade dialog
 * instead of starting an audit. Pin, Exclude and Restore in the Issues list
 * (the Opportunities inbox), and a page's work status in Pages, are for
 * admins and managers. The first render reads no more than it did before the
 * redesign.
 */

const audits = vi.hoisted(() => ({
  runAudit: vi.fn(),
  runAuditsBulk: vi.fn(),
  getAuditPages: vi.fn(),
  getAuditHub: vi.fn(),
  getAuditHubExtras: vi.fn(),
  setOpportunityPrefs: vi.fn(),
  setAuditPageWorkStatus: vi.fn(),
  getAuditSettings: vi.fn(),
  getAuditTemplates: vi.fn(),
  saveAuditSettings: vi.fn(),
  deleteAudit: vi.fn(),
}));
vi.mock('@/lib/actions/audits', () => audits);
// The visit's bookkeeping (the dots): reads and writes counted with the page's own.
const seenActions = vi.hoisted(() => ({ readPageSeen: vi.fn(), markPageSeen: vi.fn() }));
vi.mock('@/lib/actions/user-brand-state', () => seenActions);
type TestBrand = { id: string; name: string; domains: { domain: string; isPrimary: boolean }[] };
const brandState = vi.hoisted(() => ({
  getActiveBrand: () => undefined,
  activeBrandId: 'b1' as string | null,
  brands: [] as TestBrand[],
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: Object.assign((select: (state: unknown) => unknown) => select(brandState), {
    getState: () => brandState,
  }),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => ({ canManage: role.canManage }) }));
const push = vi.hoisted(() => vi.fn());
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
// The address the page opens with (?tab=…).
const address = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(address.query) }));
vi.mock('@/components/ai-usage/ai-usage-meter', () => ({
  HeaderWithAiUsage: ({ children }: { children: ReactNode }) => (
    <div data-testid="page-header">{children}</div>
  ),
}));
// The page's cards and lists have tests of their own; here they stay out of
// the way, and say they were drawn. Site trust reads on mount: its mounts count as reads.
const trust = vi.hoisted(() => ({ mounts: 0 }));
vi.mock('./_site-trust-card', async () => {
  const { useEffect } = await import('react');
  return {
    SiteTrustCard: () => {
      useEffect(() => {
        trust.mounts += 1;
      }, []);
      return <div data-testid="site-trust" />;
    },
  };
});
vi.mock('./_charts', () => ({ ScoreTrendChart: () => <div data-testid="score-chart" /> }));
const pagesTable = vi.hoisted(() => ({
  props: null as null | {
    pages: { key: string; url: string; workStatus?: string | null }[];
    total: number;
    onLoadMore: () => void;
    onDeleteRun?: (id: string) => void;
    onWorkStatus?: (page: { key: string; url: string }, status: string | null) => void;
    onSelect: (keys: string[], on: boolean) => void;
    headerAction?: ReactNode;
    toolbar?: ReactNode;
  },
}));
vi.mock('./_pages-table', () => ({
  AuditPagesTable: (props: NonNullable<typeof pagesTable.props>) => {
    pagesTable.props = props;
    return (
      <div data-testid="pages-table">
        {props.headerAction}
        {props.toolbar}
      </div>
    );
  },
}));
// The Board has tests of its own: here, what the page hands it.
const pageBoard = vi.hoisted(() => ({
  props: null as null | {
    brandId: string;
    since?: string;
    version: number;
    onStatusChange?: (
      page: { key: string; url: string; workStatus?: string | null },
      status: string | null,
    ) => Promise<boolean> | undefined;
  },
}));
vi.mock('./_page-board', () => ({
  AuditPageBoard: (props: NonNullable<typeof pageBoard.props>) => {
    pageBoard.props = props;
    return <div data-testid="page-board" />;
  },
}));
// The bulk bar shows only the buttons the page puts in it.
vi.mock('./_bulk-bar', () => ({
  AuditBulkBar: ({ children, onAudit }: { children?: ReactNode; onAudit: () => void }) => (
    <div data-testid="bulk-bar">
      <button type="button" onClick={onAudit}>
        Bulk audit
      </button>
      {children}
    </div>
  ),
  ExportMenu: () => <div data-testid="export-menu" />,
}));
// The cards: what the page hands them.
const cards = vi.hoisted(() => ({
  props: null as null | {
    overview: unknown;
    quota: unknown;
    coverage?: unknown;
    onShowNotAudited?: () => void;
    onOpenSettings?: () => void;
  },
}));
vi.mock('./_overview-cards', () => ({
  AuditOverviewCards: (props: NonNullable<typeof cards.props>) => {
    cards.props = props;
    return <div data-testid="overview-cards" />;
  },
}));
// The inbox (the Issues tab): what the page hands it, and its bulk bar.
const inbox = vi.hoisted(() => ({
  props: null as null | {
    opportunities: { path: string }[];
    onSelect: (keys: string[], on: boolean) => void;
    onRestore?: (urls: string[]) => void;
  },
}));
vi.mock('./_opportunities-table', async (importOriginal) => ({
  // The real helpers: what an audit of the rows starts.
  opportunityPagesToAudit: (await importOriginal<typeof import('./_opportunities-table')>())
    .opportunityPagesToAudit,
  OpportunitiesTable: (props: {
    opportunities: { path: string }[];
    onSelect: (keys: string[], on: boolean) => void;
    onRestore?: (urls: string[]) => void;
    filters?: ReactNode;
    toolbar?: ReactNode;
  }) => {
    inbox.props = props;
    return (
      <div data-testid="issues-table">
        {props.filters}
        {props.toolbar}
      </div>
    );
  },
  opportunityAuditUrls: () => [],
}));
// The settings are _settings-dialog.test.tsx's; here, that the tab row's icon opens them.
const settings = vi.hoisted(() => ({ open: false }));
vi.mock('./_settings-dialog', () => ({
  AuditSettingsDialog: ({ open }: { open: boolean }) => {
    settings.open = open;
    return null;
  },
}));
// The status strip is _auto-run-notice.test.tsx's; here, what the page hands it.
const strip = vi.hoisted(() => ({
  props: null as null | {
    run: unknown;
    auto?: unknown;
    loading?: boolean;
    onViewPages?: () => void;
    onViewIssues?: () => void;
    onSetUp?: () => void;
  },
}));
vi.mock('./_auto-run-notice', () => ({
  AutoRunNotice: (props: NonNullable<typeof strip.props>) => {
    strip.props = props;
    return <div data-testid="status-strip" />;
  },
}));
vi.mock('./_quota-meter', () => ({ EmptyPoolMessage: () => null }));
vi.mock('./_use-pages-export', () => ({
  usePagesExport: () => ({ exporting: false, exportAll: vi.fn(), exportPages: vi.fn() }),
}));
// Callable too: a page audited minutes ago asks with a plain toast.
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('@/lib/analytics', () => analytics);
/** The site_audit_run events sent, in order. */
const flows = () =>
  analytics.track.mock.calls.filter(([event]) => String(event).startsWith('flow_'));
const STARTED = ['flow_started', { flow: 'site_audit_run' }];
const COMPLETED = ['flow_completed', { flow: 'site_audit_run' }];

const { chatPage } = vi.hoisted(() => ({ chatPage: vi.fn() }));
vi.mock('@/components/chat/panel/chat-panel-context', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useChatPageContext: chatPage,
}));
const { default: SiteAuditPage } = await import('./page');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();
const ACME: TestBrand = {
  id: 'b1',
  name: 'Acme',
  domains: [{ domain: 'acme.com', isPrimary: true }],
};

const hub = (over: Record<string, unknown> = {}) => ({
  pages: { pages: [], total: 0, primaryHost: 'acme.com' },
  quota: { used: 0, limit: 10, remaining: 10 },
  trend: null,
  overview: null,
  latestRun: null,
  ...over,
});
const opportunity = (over: Record<string, unknown> = {}) => ({
  key: 'acme.com/pricing',
  url: 'https://acme.com/pricing',
  path: '/pricing',
  title: 'Pricing',
  reasons: [],
  pinned: false,
  running: false,
  aiVisits: null,
  lastAudit: null,
  priority: 50,
  priorityParts: { value: 50, opportunity: 50, ease: 50 },
  ...over,
});
const inboxOf = (rows: unknown[], over: Record<string, unknown> = {}) => ({
  opportunities: { opportunities: rows, excluded: [], staleDays: 90, coverage: null, ...over },
  latestRun: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  role.canManage = true;
  inbox.props = null;
  pagesTable.props = null;
  pageBoard.props = null;
  cards.props = null;
  strip.props = null;
  settings.open = false;
  trust.mounts = 0;
  address.query = '';
  brandState.activeBrandId = 'b1';
  brandState.brands = [ACME];
  window.history.replaceState(null, '', '/dashboard/audit');
  seenActions.readPageSeen.mockResolvedValue({});
  seenActions.markPageSeen.mockResolvedValue({ ok: true });
  audits.getAuditHub.mockResolvedValue(hub());
  audits.getAuditHubExtras.mockResolvedValue(inboxOf([]));
  audits.runAudit.mockResolvedValue({ audit: { id: 'a1' } });
  // jsdom scrolls nothing; the tabs are scrolled to.
  Element.prototype.scrollIntoView = vi.fn();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.replaceChildren();
});

async function render(isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <SiteAuditPage />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

const runButton = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Run Audit')!;
const urlField = () =>
  container.querySelector<HTMLInputElement>('input[aria-label="Website URL"]')!;
const pressEnter = () =>
  act(async () => {
    urlField().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
/** Types into the URL field as a person would (React reads the native value). */
const typeUrl = (value: string) =>
  act(async () => {
    const input = urlField();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const tab = (id: string) => container.querySelector<HTMLElement>(`[role="tab"][data-tab="${id}"]`);
const tabNames = () =>
  [...container.querySelectorAll<HTMLElement>('[role="tab"][data-tab]')].map((t) => t.textContent);
const selectedTab = () =>
  container.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.dataset.tab;
const openTab = (id: string) => act(async () => tab(id)!.click());
const named = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name);
const shown = (testId: string) => container.querySelector(`[data-testid="${testId}"]`) !== null;

describe('SiteAuditPage Run audit', () => {
  it('starts no audit on a read-only workspace: the button and Enter open the upgrade dialog', async () => {
    await render(true);
    await act(async () => runButton().click());
    expect(openUpgrade).toHaveBeenLastCalledWith('Running an audit needs a plan');
    await pressEnter();
    expect(openUpgrade).toHaveBeenCalledTimes(2);
    expect(openUpgrade).toHaveBeenLastCalledWith('Running an audit needs a plan');
    expect(audits.runAudit).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The wall is the dialog's to count: no flow started.
    expect(flows()).toEqual([]);
  });

  // The server reads 0 of 0 without an active plan (noPlan): not "used up".
  it('keeps Run Audit clickable without an active plan, with no red 0/0: it opens the upgrade dialog', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({ quota: { used: 12, limit: 0, remaining: 0, noPlan: true } }),
    );
    await render(true);
    expect(runButton().disabled).toBe(false);
    expect(container.textContent).not.toContain('0/0');
    expect(container.querySelector('.text-destructive')).toBeNull();
    await act(async () => runButton().click());
    expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Running an audit needs a plan');
    expect(audits.runAudit).not.toHaveBeenCalled();
  });

  it('still keeps Run Audit off with the red count once an active plan is used up', async () => {
    audits.getAuditHub.mockResolvedValue(hub({ quota: { used: 10, limit: 10, remaining: 0 } }));
    await render(false);
    expect(runButton().disabled).toBe(true);
    expect(container.querySelector('.text-destructive')?.textContent).toContain('0/10');
  });

  it('starts an audit on the button on an active plan, and opens it', async () => {
    await render(false);
    await act(async () => runButton().click());
    expect(audits.runAudit).toHaveBeenCalledExactlyOnceWith('b1', 'https://acme.com');
    expect(push).toHaveBeenCalledWith('/dashboard/audit/a1');
    expect(openUpgrade).not.toHaveBeenCalled();
    expect(flows()).toEqual([STARTED, COMPLETED]);
    expect(JSON.stringify(analytics.track.mock.calls)).not.toContain('acme');
  });

  it('fails site_audit_run when the audit couldn’t start, sending no message', async () => {
    audits.runAudit.mockRejectedValue(new Error('Server error: 500'));
    await render(false);
    await act(async () => runButton().click());
    expect(toast.error).toHaveBeenCalledWith('Server error: 500');
    expect(flows()).toEqual([
      STARTED,
      ['flow_failed', { flow: 'site_audit_run', error_code: null }],
    ]);
  });

  it('starts an audit on Enter on an active plan', async () => {
    await render(false);
    await pressEnter();
    expect(audits.runAudit).toHaveBeenCalledExactlyOnceWith('b1', 'https://acme.com');
    expect(openUpgrade).not.toHaveBeenCalled();
  });

  it('runs the address typed, and asks for one when the field is empty', async () => {
    await render(false);
    await typeUrl('  ');
    await act(async () => runButton().click());
    expect(toast.error).toHaveBeenCalledWith('Enter a URL to audit.');
    expect(audits.runAudit).not.toHaveBeenCalled();

    await typeUrl('https://acme.com/pricing');
    await act(async () => runButton().click());
    expect(audits.runAudit).toHaveBeenCalledExactlyOnceWith('b1', 'https://acme.com/pricing');
  });

  it('is on every tab, the page’s main action', async () => {
    await render(false);
    for (const id of ['overview', 'pages', 'issues']) {
      await openTab(id);
      expect(selectedTab()).toBe(id);
      expect(urlField()).not.toBeNull();
      expect(runButton()).toBeDefined();
    }
  });
});

describe('SiteAuditPage the URL field', () => {
  it("holds the open brand's own address on entry, ready to run, from the brand already loaded", async () => {
    await render(false);
    expect(urlField().value).toBe('https://acme.com');
    // No read of its own: the brand list is the app's.
    expect(audits.getAuditHub).toHaveBeenCalledOnce();
  });

  it('takes the first domain when none is primary, without doubling its scheme', async () => {
    brandState.brands = [
      { ...ACME, domains: [{ domain: 'https://www.acme.com', isPrimary: false }] },
    ];
    await render(false);
    expect(urlField().value).toBe('https://www.acme.com');
  });

  it('stays empty with its placeholder for a brand without a domain', async () => {
    brandState.brands = [{ ...ACME, domains: [] }];
    await render(false);
    expect(urlField().value).toBe('');
    expect(urlField().placeholder).toBe('https://example.com/page');
  });

  it('keeps what the person typed; another brand shows its own address again', async () => {
    brandState.brands = [
      ACME,
      { id: 'b2', name: 'Beta', domains: [{ domain: 'beta.io', isPrimary: true }] },
    ];
    await render(false);
    await typeUrl('https://rival.com/page');
    expect(urlField().value).toBe('https://rival.com/page');
    // A failed run keeps it, to fix and run again.
    audits.runAudit.mockRejectedValueOnce(new Error('Server error: 500'));
    await act(async () => runButton().click());
    expect(urlField().value).toBe('https://rival.com/page');

    brandState.activeBrandId = 'b2';
    await render(false);
    expect(urlField().value).toBe('https://beta.io');
    brandState.activeBrandId = 'b1';
    await render(false);
    expect(urlField().value).toBe('https://acme.com');
  });
});

describe('SiteAuditPage tabs', () => {
  it('opens on Overview with Overview · Pages · Issues and their counts, the lists unread', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [], total: 409, primaryHost: 'acme.com' } }),
    );
    audits.getAuditHubExtras.mockResolvedValue(
      inboxOf([opportunity(), opportunity({ key: 'k2' })]),
    );
    await render(false);
    expect(tabNames()).toEqual(['Overview', 'Pages409', 'Issues2']);
    expect(selectedTab()).toBe('overview');
    expect(shown('status-strip')).toBe(true);
    // The lists draw only once their tab opens.
    expect(shown('pages-table')).toBe(false);
    expect(shown('issues-table')).toBe(false);
    expect(window.location.search).toBe('');
  });

  it('keeps the tab in the address: ?tab=pages, ?tab=issues, Overview plain', async () => {
    await render(false);
    await openTab('pages');
    expect(window.location.search).toBe('?tab=pages');
    await openTab('issues');
    expect(window.location.search).toBe('?tab=issues');
    expect(shown('issues-table')).toBe(true);
    await openTab('overview');
    expect(window.location.search).toBe('');
  });

  it.each([
    ['tab=pages', 'pages'],
    ['tab=issues', 'issues'],
    // The address the Opportunities list had (links and bookmarks from before).
    ['tab=opportunities', 'issues'],
    ['tab=settings', 'overview'],
  ])('opens ?%s on %s', async (query, id) => {
    address.query = query;
    await render(false);
    expect(selectedTab()).toBe(id);
  });

  it('turns the Issues count red while the latest auto-audit found critical issues', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({
        latestRun: {
          id: 'r1',
          day: 28,
          status: 'completed',
          startedAt: '2026-11-27T00:00:00Z',
          finishedAt: '2026-11-27T01:00:00Z',
          pages: 6,
          completed: 6,
          running: 0,
          criticalIssues: 53,
        },
      }),
    );
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([opportunity()]));
    await render(false);
    const count = tab('issues')!.querySelector<HTMLElement>('[data-critical]')!;
    expect(count.className).toContain('text-red-600');
    expect(count.className).toContain('dark:text-red-400');
    expect(count.textContent).toBe('1 · 53 critical issues');
    expect(tab('pages')!.querySelector('[data-critical]')).toBeNull();
  });

  it('keeps Issues grey with no critical issues', async () => {
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([opportunity()]));
    await render(false);
    expect(tab('issues')!.querySelector('[data-critical]')).toBeNull();
    expect(tab('issues')!.textContent).toBe('Issues1');
  });

  it('leaves Issues out when the inbox couldn’t be read, and shows Overview for ?tab=issues', async () => {
    address.query = 'tab=issues';
    audits.getAuditHubExtras.mockRejectedValue(new Error('down'));
    await render(false);
    await settle();
    expect(tab('issues')).toBeNull();
    expect(selectedTab()).toBe('overview');
    expect(tabNames()).toEqual(['Overview', 'Pages0']);
  });

  it('starts another brand on Overview', async () => {
    brandState.brands = [ACME, { id: 'b2', name: 'Beta', domains: [] }];
    address.query = 'tab=pages';
    await render(false);
    expect(selectedTab()).toBe('pages');
    brandState.activeBrandId = 'b2';
    await render(false);
    expect(selectedTab()).toBe('overview');
    expect(window.location.search).toBe('');
  });
});

describe('SiteAuditPage Overview', () => {
  const overview = {
    primaryHost: 'acme.com',
    pages: 409,
    otherPages: 0,
    siteScore: 0.71,
    siteScoreChange: 1,
    authority: 0.67,
    eeat: 0.42,
    lowestCategory: { key: 'eeat', score: 0.42 },
    gaps: [
      {
        key: 'outbound-links',
        label: 'Outbound authority links',
        category: 'authority',
        pages: 404,
      },
    ],
  };
  const auto = {
    enabled: true,
    setting: null,
    emailAfterRun: false,
    perRun: 25,
    reserved: 25,
    used: 0,
    running: 0,
    periodStart: '2026-11-01T00:00:00Z',
    periodEnd: '2026-12-01T00:00:00Z',
    runs: [],
    nextRun: null,
  };
  const latestRun = {
    id: 'r1',
    day: 28,
    status: 'completed',
    startedAt: '2026-11-27T00:00:00Z',
    finishedAt: '2026-11-27T01:00:00Z',
    pages: 6,
    completed: 6,
    running: 0,
    criticalIssues: 53,
  };

  it('hands the cards and the strip the data already read: the hub, then the inbox', async () => {
    const coverage = { pages: 500, audited: 300, never: 100, stale: 100 };
    const quota = { used: 0, limit: -1, remaining: -1, auto };
    audits.getAuditHub.mockResolvedValue(hub({ overview, quota, latestRun }));
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([opportunity()], { coverage }));
    await render(false);
    expect(cards.props!.overview).toEqual(overview);
    expect(cards.props!.quota).toEqual(quota);
    expect(cards.props!.coverage).toEqual(coverage);
    expect(strip.props!.run).toEqual(latestRun);
    expect(strip.props!.auto).toEqual(auto);
    expect(strip.props!.loading).toBe(false);
  });

  it('opens Issues from the strip’s View issues, and Pages from View pages', async () => {
    audits.getAuditHub.mockResolvedValue(hub({ latestRun }));
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([opportunity()]));
    await render(false);
    await act(async () => strip.props!.onViewIssues!());
    expect(selectedTab()).toBe('issues');
    expect(window.location.search).toBe('?tab=issues');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(inbox.props!.opportunities.map((o) => o.path)).toEqual(['/pricing']);

    await openTab('overview');
    await act(async () => strip.props!.onViewPages!());
    expect(selectedTab()).toBe('pages');
  });

  it('has no View issues while Issues has nothing to show', async () => {
    await render(false);
    expect(strip.props!.onViewIssues).toBeUndefined();
  });

  it('draws Score over time and Category breakdown from the hub’s trend, ranged from the tab row', async () => {
    const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
    const categories = (structure: number) => ({
      structure: { score: structure, evaluated: 1, total: 1 },
      content: { score: 0.68, evaluated: 1, total: 1 },
      authority: { score: 0.67, evaluated: 1, total: 1 },
      eeat: { score: 0.42, evaluated: 1, total: 1 },
      trust: { score: 0.97, evaluated: 1, total: 1 },
    });
    audits.getAuditHub.mockResolvedValue(
      hub({
        trend: {
          primaryDomain: 'acme.com',
          points: [
            { id: 'p1', createdAt: day(20), totalScore: 0.69, categoryScores: categories(0.9) },
            { id: 'p2', createdAt: day(1), totalScore: 0.71, categoryScores: categories(0.91) },
          ],
        },
      }),
    );
    await render(false);
    const trend = container.querySelector('[data-testid="audit-score-trend"]')!;
    expect(trend.textContent).toContain('Score over time');
    expect(trend.textContent).toContain('acme.com');
    expect(trend.textContent).toContain('71/100+2 in range');
    expect(shown('score-chart')).toBe(true);
    const bars = container.querySelector('[data-testid="audit-category-breakdown"]')!;
    expect(bars.textContent).toBe(
      'Category breakdownStructure91/100Content68/100Authority67/100E-E-A-T42/100Trust97/100',
    );

    // The range sits in the tab row, and narrows the trend.
    const range = container.querySelector('[data-slot="audit-actions"] [role="group"]')!;
    expect([...range.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      '7d',
      '30d',
      '90d',
      'All',
    ]);
    const sevenDays = [...range.querySelectorAll('button')].find((b) => b.textContent === '7d')!;
    await act(async () => sevenDays.click());
    expect(trend.textContent).not.toContain('in range');
    expect(chatPage.mock.lastCall![0].dateRange.from).toBe('7d');
  });

  it('shows the range on Overview only, where the trend is', async () => {
    await render(false);
    const range = () => container.querySelector('[data-slot="audit-actions"] [role="group"]');
    expect(range()).not.toBeNull();
    await openTab('pages');
    expect(range()).toBeNull();
  });

  it('holds the strip’s and trend’s places while the hub loads', async () => {
    audits.getAuditHub.mockReturnValue(new Promise(() => {}));
    await render(false);
    expect(strip.props!.loading).toBe(true);
    expect(shown('audit-trend-skeleton')).toBe(true);
    expect(tabNames()).toEqual(['Overview', 'Pages', 'Issues']);
  });

  it('shows the first-run card when nothing is audited and nothing waits', async () => {
    await render(false);
    expect(container.textContent).toContain('Audit any page for AI search readiness');
  });

  it('says the hub couldn’t be read, with Retry, on every tab', async () => {
    audits.getAuditHub.mockRejectedValueOnce(new Error('Server error: 502'));
    await render(false);
    expect(container.textContent).toContain('Server error: 502');
    await openTab('pages');
    expect(container.textContent).toContain('Server error: 502');
    await act(async () => named('Retry')!.click());
    expect(audits.getAuditHub).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain('Server error: 502');
  });

  it('keeps Site trust on Overview', async () => {
    vi.stubEnv('NEXT_PUBLIC_CONTENT_QUALITY_PHASE', '1');
    await render(false);
    expect(shown('site-trust')).toBe(true);
    await openTab('pages');
    expect(shown('site-trust')).toBe(false);
  });
});

/**
 * The redesign's tab row: Site Audit's settings as a sliders icon named on
 * hover, never pinned open, opening the same settings.
 */
describe('SiteAuditPage settings icon', () => {
  it('shows Site Audit settings as an icon named on hover in the tab row, opening the settings', async () => {
    await render(false);
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Site Audit settings"]',
    )!;
    expect(button.textContent).toBe('');
    expect(button.dataset.action).toBe('audit.settings');
    expect(button.closest('[data-slot="audit-actions"]')).not.toBeNull();
    expect(button.closest('[data-testid="page-header"]')).toBeNull();
    const span = button.closest<HTMLElement>('[data-slot="header-icon-action"]')!;
    expect(span).not.toBeNull();
    const tip = () => document.querySelector('[data-slot="tooltip-content"]');
    expect(tip()).toBeNull();
    await act(async () => {
      span.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      span.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }));
      span.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 250)));
    expect(tip()?.textContent).toBe('Site Audit settings');

    expect(settings.open).toBe(false);
    await act(async () => button.click());
    expect(settings.open).toBe(true);
  });

  it('is on every tab', async () => {
    await render(false);
    for (const id of ['pages', 'issues']) {
      await openTab(id);
      expect(container.querySelector('button[aria-label="Site Audit settings"]')).not.toBeNull();
    }
  });

  it('opens the settings from the strip’s Set up for managers, and from the cards’ How it works', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({
        overview: {
          primaryHost: 'acme.com',
          pages: 0,
          otherPages: 0,
          siteScore: null,
          siteScoreChange: null,
          authority: null,
          eeat: null,
          lowestCategory: null,
          gaps: [],
        },
      }),
    );
    await render(false);
    await act(async () => strip.props!.onSetUp!());
    expect(settings.open).toBe(true);
    role.canManage = false;
    await render(false);
    expect(strip.props!.onSetUp).toBeUndefined();
    expect(cards.props!.onOpenSettings).toBeTypeOf('function');
  });
});

describe('SiteAuditPage a page audited minutes ago', () => {
  it('asks first: Open it opens that audit, Audit again starts a new one', async () => {
    const finishedAt = new Date(Date.now() - 4 * 60_000).toISOString();
    audits.runAudit
      .mockReset()
      .mockResolvedValueOnce({ recent: { auditId: 'a0', finishedAt } })
      .mockResolvedValueOnce({ audit: { id: 'a2' } });
    await render(false);
    await act(async () => runButton().click());

    expect(push).not.toHaveBeenCalled();
    const [question, options] = toast.mock.calls[0] as [
      string,
      { cancel: { onClick: () => void }; action: { onClick: () => void } },
    ];
    expect(question).toBe('Audited 4 min ago. Open it or audit again?');
    options.cancel.onClick();
    expect(push).toHaveBeenCalledWith('/dashboard/audit/a0');

    await act(async () => options.action.onClick());
    expect(audits.runAudit).toHaveBeenLastCalledWith('b1', 'https://acme.com', { force: true });
    expect(push).toHaveBeenLastCalledWith('/dashboard/audit/a2');
    // One Run audit, which Audit again finished.
    expect(flows()).toEqual([STARTED, COMPLETED]);
  });
});

describe('SiteAuditPage Pages tab', () => {
  const row = (key: string) => ({
    key,
    host: 'acme.com',
    path: `/${key}`,
    url: `https://acme.com/${key}`,
    auditId: `a-${key}`,
    score: 0.6,
    previousScore: null,
    firstScore: null,
    firstAuditedAt: null,
    status: 'good',
    lastAuditedAt: '2026-11-19T10:00:00Z',
    trend: [],
    issues: 2,
    runs: [],
    runCount: 1,
  });

  it('lists the pages with Group by template, Export, Load more, delete and Re-audit, as before', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one'), row('two')], total: 60, primaryHost: 'acme.com' } }),
    );
    audits.getAuditPages.mockResolvedValue({
      pages: [row('three')],
      total: 60,
      primaryHost: 'acme.com',
    });
    audits.getAuditTemplates.mockResolvedValue([]);
    await render(false);
    await openTab('pages');
    expect(pagesTable.props!.total).toBe(60);
    expect(pagesTable.props!.onDeleteRun).toBeTypeOf('function');
    expect(shown('export-menu')).toBe(true);

    // Group by template reads the templates only once it's on.
    expect(audits.getAuditTemplates).not.toHaveBeenCalled();
    await act(async () => named('Group by template')!.click());
    expect(audits.getAuditTemplates).toHaveBeenCalledExactlyOnceWith('b1');

    await act(async () => pagesTable.props!.onLoadMore());
    expect(audits.getAuditPages).toHaveBeenCalledWith('b1', 2, 50, undefined);
    expect(pagesTable.props!.pages.map((p) => p.key)).toEqual(['one', 'two', 'three']);

    // Re-audit asks first, in the confirm dialog.
    await act(async () => pagesTable.props!.onSelect(['one'], true));
    await act(async () => named('Bulk audit')!.click());
    expect(document.querySelector('[role=dialog]')!.textContent).toContain('Audit 1 page');
  });

  it('gives other members no delete, and no work status to set', async () => {
    role.canManage = false;
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one')], total: 1, primaryHost: 'acme.com' } }),
    );
    await render(false);
    await openTab('pages');
    expect(pagesTable.props!.onDeleteRun).toBeUndefined();
    expect(pagesTable.props!.onWorkStatus).toBeUndefined();
  });

  it("shows a page's new work status at once, and the old one again when it isn't saved", async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({
        pages: {
          pages: [{ ...row('one'), workStatus: 'todo' }, row('two')],
          total: 2,
          primaryHost: 'acme.com',
        },
      }),
    );
    let save!: () => void;
    audits.setAuditPageWorkStatus.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        save = resolve;
      }),
    );
    await render(false);
    await openTab('pages');
    const status = () => pagesTable.props!.pages.map((p) => p.workStatus ?? null);

    await act(async () => {
      void pagesTable.props!.onWorkStatus!(pagesTable.props!.pages[0], 'in_progress');
    });
    expect(audits.setAuditPageWorkStatus).toHaveBeenCalledExactlyOnceWith(
      'b1',
      ['https://acme.com/one'],
      'in_progress',
    );
    expect(status()).toEqual(['in_progress', null]);
    await act(async () => save());
    expect(status()).toEqual(['in_progress', null]);

    audits.setAuditPageWorkStatus.mockRejectedValueOnce(new Error('down'));
    await act(async () => pagesTable.props!.onWorkStatus!(pagesTable.props!.pages[1], 'done'));
    expect(status()).toEqual(['in_progress', null]);
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('Failed to update status');
  });

  it('sets no work status on a read-only workspace: the upgrade dialog opens', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one')], total: 1, primaryHost: 'acme.com' } }),
    );
    await render(true);
    await openTab('pages');
    await act(async () => pagesTable.props!.onWorkStatus!(pagesTable.props!.pages[0], 'done'));
    expect(openUpgrade).toHaveBeenCalledWith('Setting a work status needs a plan');
    expect(audits.setAuditPageWorkStatus).not.toHaveBeenCalled();
  });

  it('switches the Pages tab to its Board and back, keeping the view in the address', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one')], total: 1, primaryHost: 'acme.com' } }),
    );
    await render(false);
    await openTab('pages');
    const toggle = (view: string) =>
      container.querySelector<HTMLButtonElement>(`[data-action="audit.view.${view}"]`)!;
    expect(toggle('list').getAttribute('aria-pressed')).toBe('true');

    await act(async () => toggle('board').click());
    expect(container.querySelector('[data-testid="pages-table"]')).toBeNull();
    expect(container.querySelector('[data-testid="page-board"]')).not.toBeNull();
    expect(pageBoard.props).toMatchObject({ brandId: 'b1', since: undefined });
    expect(pageBoard.props!.onStatusChange).toBeTypeOf('function');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('board');
    expect(toggle('board').getAttribute('aria-pressed')).toBe('true');

    await act(async () => toggle('list').click());
    expect(container.querySelector('[data-testid="pages-table"]')).not.toBeNull();
    expect(new URLSearchParams(window.location.search).get('view')).toBeNull();
  });

  it('opens the Board from the address, with no status to set for other members', async () => {
    role.canManage = false;
    address.query = 'tab=pages&view=board';
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one')], total: 1, primaryHost: 'acme.com' } }),
    );
    await render(false);
    await settle();
    expect(container.querySelector('[data-testid="page-board"]')).not.toBeNull();
    expect(pageBoard.props!.onStatusChange).toBeUndefined();
  });

  it("tells the Board whether a page's status was saved, and runs none while read-only", async () => {
    address.query = 'tab=pages&view=board';
    audits.getAuditHub.mockResolvedValue(
      hub({ pages: { pages: [row('one')], total: 1, primaryHost: 'acme.com' } }),
    );
    await render(false);
    await settle();
    const page = { ...row('one'), workStatus: null };

    audits.setAuditPageWorkStatus.mockResolvedValueOnce(undefined);
    await act(async () => {
      await expect(pageBoard.props!.onStatusChange!(page, 'todo')).resolves.toBe(true);
    });
    audits.setAuditPageWorkStatus.mockRejectedValueOnce(new Error('down'));
    await act(async () => {
      await expect(pageBoard.props!.onStatusChange!(page, 'done')).resolves.toBe(false);
    });
    expect(toast.error).toHaveBeenCalledWith('Failed to update status');

    await render(true);
    expect(pageBoard.props!.onStatusChange!(page, 'done')).toBeUndefined();
    expect(openUpgrade).toHaveBeenCalledWith('Setting a work status needs a plan');
    expect(audits.setAuditPageWorkStatus).toHaveBeenCalledTimes(2);
  });

  it('says no pages are audited yet on an empty list', async () => {
    address.query = 'tab=pages';
    await render(false);
    expect(container.textContent).toContain('No pages audited yet.');
  });
});

describe('SiteAuditPage Issues tab (the Opportunities inbox)', () => {
  const page = opportunity();
  const selectPage = async () => {
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([page]));
    address.query = 'tab=issues';
    await render(false);
    await act(async () => inbox.props!.onSelect([page.key], true));
  };

  it('opens the pages without a current audit from Pages audited, filtered (customer priorities item 11)', async () => {
    const coverage = { pages: 2, audited: 1, never: 1, stale: 0 };
    const notAudited = opportunity({
      key: 'acme.com/new',
      url: 'https://acme.com/new',
      path: '/new',
      reasons: [{ type: 'never_audited' }],
    });
    audits.getAuditHub.mockResolvedValue(
      hub({
        pages: { pages: [], total: 1, primaryHost: 'acme.com' },
        overview: {
          primaryHost: 'acme.com',
          pages: 1,
          otherPages: 0,
          siteScore: 0.6,
          siteScoreChange: null,
          authority: null,
          eeat: null,
          lowestCategory: null,
          gaps: [],
        },
      }),
    );
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([page, notAudited], { coverage }));
    await render(false);
    expect(cards.props!.coverage).toEqual(coverage);
    await act(async () => cards.props!.onShowNotAudited!());
    expect(selectedTab()).toBe('issues');
    expect(window.location.search).toBe('?tab=issues');
    expect(inbox.props!.opportunities.map((o) => o.path)).toEqual(['/new']);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(container.querySelector('[role=radio][aria-checked=true]')!.textContent).toBe(
      'Not audited1',
    );
    // All again, from its chip.
    await act(async () => (container.querySelector('[role=radio]') as HTMLElement).click());
    expect(inbox.props!.opportunities).toHaveLength(2);

    // Not audited's Audit all asks first, then audits them (part 2).
    await openTab('overview');
    await act(async () => cards.props!.onShowNotAudited!());
    audits.runAuditsBulk.mockResolvedValue({ started: 1, recent: [] });
    await act(async () => named('Audit all 1')!.click());
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.textContent).toContain('Audit 1 page');
    expect(dialog.textContent).toContain('Uses 1 of the 10 audits left this month.');
    expect(audits.runAuditsBulk).not.toHaveBeenCalled();
    const go = [...dialog.querySelectorAll('button')].find(
      (b) => b.textContent === 'Audit 1 page',
    )!;
    await act(async () => go.click());
    expect(audits.runAuditsBulk).toHaveBeenCalledWith('b1', ['https://acme.com/new']);
    expect(flows()).toEqual([STARTED, COMPLETED]);
  });

  it('lets admins and managers pin, exclude and restore pages', async () => {
    await selectPage();
    expect(named('Pin')).toBeDefined();
    expect(named('Exclude')).toBeDefined();
    expect(inbox.props!.onRestore).toBeTypeOf('function');
    expect(container.textContent).not.toContain(
      'Only admins and managers can pin, exclude or restore pages.',
    );
  });

  it('gives other members no Pin, Exclude or Restore: they hold for the whole brand', async () => {
    role.canManage = false;
    await selectPage();
    expect(named('Pin')).toBeUndefined();
    expect(named('Exclude')).toBeUndefined();
    expect(inbox.props!.onRestore).toBeUndefined();
    expect(container.textContent).toContain(
      'Only admins and managers can pin, exclude or restore pages.',
    );
  });

  it('pins a page and reads the inbox again', async () => {
    audits.setOpportunityPrefs.mockResolvedValue(undefined);
    await selectPage();
    await act(async () => named('Pin')!.click());
    expect(audits.setOpportunityPrefs).toHaveBeenCalledWith('b1', [page.url], 'pinned');
    expect(audits.getAuditHubExtras).toHaveBeenCalledTimes(2);
  });

  it('holds the list’s place while the inbox is read', async () => {
    address.query = 'tab=issues';
    audits.getAuditHubExtras.mockReturnValue(new Promise(() => {}));
    await render(false);
    expect(shown('audit-list-skeleton')).toBe(true);
    expect(tab('issues')!.textContent).toBe('Issues');
  });
});

describe("what Chat's side panel sees (the owner's plan, step 9)", () => {
  const AUDIT = '11111111-1111-4111-8111-111111111111';
  const LATER = '22222222-2222-4222-8222-222222222222';
  const sent = () => chatPage.mock.lastCall![0];

  it('sends its range and the tab open: Overview, with no rows', async () => {
    await render(false);
    await settle();
    expect(sent()).toEqual({
      pageName: 'Site Audit',
      dateRange: { from: '30d', to: null, label: 'Last 30 days' },
      view: { tab: 'overview' },
    });
  });

  it('sends the Pages list by the Site Audit each row opens', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({
        pages: {
          pages: [
            {
              key: 'k1',
              host: 'acme.com',
              path: '/pricing',
              url: 'https://acme.com/pricing',
              auditId: AUDIT,
              score: 64,
              previousScore: null,
              firstScore: null,
              firstAuditedAt: null,
              status: 'completed',
              lastAuditedAt: '2026-11-10T00:00:00Z',
              trend: [],
              issues: 3,
              runs: [],
            },
          ],
          total: 3,
          primaryHost: 'acme.com',
        },
      }),
    );
    await render(false);
    await openTab('pages');
    await settle();
    expect(sent()).toEqual({
      pageName: 'Site Audit',
      dateRange: { from: '30d', to: null, label: 'Last 30 days' },
      view: {
        tab: 'pages',
        rows: [{ ref: AUDIT, label: 'https://acme.com/pricing' }],
        total: 3,
      },
    });
  });

  it('sends the Issues by their last audit, leaving out a page not audited yet', async () => {
    audits.getAuditHubExtras.mockResolvedValue(
      inboxOf([
        opportunity({
          key: 'o1',
          lastAudit: { at: '2026-11-01T00:00:00Z', score: 58, auditId: LATER },
          priority: 70,
        }),
        opportunity({
          key: 'o2',
          url: 'https://acme.com/new',
          path: '/new',
          title: 'New page',
          priority: 60,
        }),
      ]),
    );
    await render(false);
    await openTab('issues');
    await settle();
    expect(sent().view).toEqual({
      tab: 'issues',
      rows: [{ ref: LATER, label: 'Pricing' }],
    });
  });
});

describe('SiteAuditPage bulk audit progress', () => {
  const SINCE = '2026-11-19T10:00:00.000Z';
  const row = (key: string, status: string) => ({
    key,
    host: 'acme.com',
    path: `/${key}`,
    url: `https://acme.com/${key}`,
    auditId: `a-${key}`,
    score: null,
    previousScore: null,
    firstScore: null,
    firstAuditedAt: null,
    status,
    lastAuditedAt: '2026-11-19T10:00:00Z',
    trend: [],
    issues: null,
    runs: [],
    runCount: 1,
  });
  const hubWith = (running: { count: number; since: string | null }) =>
    hub({
      pages: {
        pages: [row('one', 'running'), row('two', 'running'), row('three', 'good')],
        total: 3,
        primaryHost: 'acme.com',
        running,
      },
    });
  const bar = () => container.querySelector('[role="progressbar"]');

  it('shows N of M done with a bar while audits run, on every tab', async () => {
    audits.getAuditHub.mockResolvedValue(hubWith({ count: 2, since: SINCE }));
    await render(false);
    await settle();
    expect(container.textContent).toContain('0 of 2 done');
    expect(bar()?.getAttribute('aria-valuenow')).toBe('0');
    for (const id of ['pages', 'issues']) {
      await openTab(id);
      expect(bar()).not.toBeNull();
    }
  });

  it('shows no progress when no audit is running', async () => {
    audits.getAuditHub.mockResolvedValue(hubWith({ count: 0, since: null }));
    await render(false);
    await settle();
    expect(bar()).toBeNull();
  });

  it('lists only the batch from its start with This batch, on Pages, and all pages again after', async () => {
    audits.getAuditHub.mockResolvedValue(hubWith({ count: 2, since: SINCE }));
    audits.getAuditPages.mockResolvedValue({
      pages: [row('one', 'running'), row('two', 'running')],
      total: 2,
      primaryHost: 'acme.com',
      running: { count: 2, since: SINCE },
    });
    await render(false);
    await settle();
    const toggle = () =>
      [...container.querySelectorAll('button')].find((b) =>
        ['This batch', 'All pages'].includes(b.textContent ?? ''),
      )!;
    await act(async () => toggle().click());
    expect(audits.getAuditPages).toHaveBeenLastCalledWith('b1', 0, 50, SINCE);
    expect(toggle().textContent).toBe('All pages');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(selectedTab()).toBe('pages');

    await act(async () => toggle().click());
    expect(audits.getAuditPages).toHaveBeenLastCalledWith('b1', 0, 50, undefined);
    expect(toggle().textContent).toBe('This batch');
  });
});

// The hub shows the page; the inbox (Issues) fills in after it, without
// moving what is shown.
describe('SiteAuditPage opening', () => {
  it('shows the page once the hub is in, and fills Issues when the inbox follows', async () => {
    audits.getAuditHub.mockResolvedValue(
      hub({
        trend: {
          primaryDomain: 'acme.com',
          points: [{ createdAt: new Date().toISOString(), totalScore: 0.7, categoryScores: {} }],
        },
      }),
    );
    let resolveExtras!: (value: unknown) => void;
    audits.getAuditHubExtras.mockReturnValue(new Promise((resolve) => (resolveExtras = resolve)));
    await render(false);

    expect(audits.getAuditHub).toHaveBeenCalledOnce();
    expect(audits.getAuditHubExtras).toHaveBeenCalledOnce();
    // The hub is in, the inbox isn't: the trend shows, Issues waits without a count.
    expect(shown('audit-trend-skeleton')).toBe(false);
    expect(container.textContent).toContain('Score over time');
    expect(tabNames()).toEqual(['Overview', 'Pages0', 'Issues']);

    await act(async () => resolveExtras(inboxOf([opportunity()])));
    expect(tabNames()).toEqual(['Overview', 'Pages0', 'Issues1']);
  });
});

/**
 * The owner's speed condition: the redesign reads nothing more on the first
 * render. Before it (measured on the page as it was, 2026-11-30): the hub,
 * the inbox, the last looks, "seen" for auto-audit, and Site trust, plus
 * "seen" for Opportunities when it opened first (the inbox had rows): 5 or
 * 6. Pages and Issues read nothing of their own until opened.
 */
describe('SiteAuditPage reads on the first render', () => {
  const READS_BEFORE = { emptyInbox: 5, inboxWithRows: 6 };
  const reads = () => ({
    getAuditHub: audits.getAuditHub.mock.calls.length,
    getAuditHubExtras: audits.getAuditHubExtras.mock.calls.length,
    getAuditPages: audits.getAuditPages.mock.calls.length,
    getAuditTemplates: audits.getAuditTemplates.mock.calls.length,
    getAuditSettings: audits.getAuditSettings.mock.calls.length,
    readPageSeen: seenActions.readPageSeen.mock.calls.length,
    markPageSeen: seenActions.markPageSeen.mock.calls.length,
    siteTrust: trust.mounts,
  });
  const total = () => Object.values(reads()).reduce((sum, n) => sum + n, 0);

  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_CONTENT_QUALITY_PHASE', '1'));

  it.each([
    ['an empty inbox', [], READS_BEFORE.emptyInbox],
    ['an inbox with rows', [opportunity()], READS_BEFORE.inboxWithRows],
  ])('makes no more reads on Overview with %s than before', async (_name, rows, before) => {
    audits.getAuditHubExtras.mockResolvedValue(inboxOf(rows));
    await render(false);
    await settle();
    expect(reads()).toEqual({
      getAuditHub: 1,
      getAuditHubExtras: 1,
      getAuditPages: 0,
      getAuditTemplates: 0,
      getAuditSettings: 0,
      readPageSeen: 1,
      markPageSeen: 1,
      siteTrust: 1,
    });
    expect(seenActions.markPageSeen).toHaveBeenCalledExactlyOnceWith('b1', 'audit/auto');
    expect(total()).toBeLessThanOrEqual(before);
  });

  it('reads nothing more when a list opens: Pages and Issues draw what the first reads brought', async () => {
    audits.getAuditHubExtras.mockResolvedValue(inboxOf([opportunity()]));
    await render(false);
    await settle();
    const first = reads();
    await openTab('pages');
    await openTab('issues');
    await settle();
    // Only the Issues tab's look, kept for its dot.
    expect(reads()).toEqual({ ...first, markPageSeen: first.markPageSeen + 1 });
    expect(seenActions.markPageSeen).toHaveBeenLastCalledWith('b1', 'audit/opportunities');
  });

  it('reads less on a link to a list: no Site trust off Overview', async () => {
    address.query = 'tab=pages';
    await render(false);
    await settle();
    expect(reads().siteTrust).toBe(0);
    expect(total()).toBe(4);
  });
});
