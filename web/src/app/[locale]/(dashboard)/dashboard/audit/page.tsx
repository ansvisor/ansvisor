'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useCaughtErrorText, useServerErrorText } from '@/hooks/use-server-error';
import { toast } from 'sonner';
import {
  Loader2,
  Sparkles,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  RefreshCw,
  Pin,
  EyeOff,
  Layers,
  Link as LinkIcon,
  Settings2,
} from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { useRecentAudit } from '@/components/audit/use-recent-audit';
import { useSearchParams } from 'next/navigation';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { TablePager, usePageSize } from '@/components/table-pager';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { DateRangeFilter } from '@/components/filters/date-range-filter';
import { qualityPhase } from '@/lib/content/quality';
import { useBrandStore } from '@/stores/use-brand-store';
import { useUserRole } from '@/hooks/use-user-role';
import { useDotViewer } from '@/components/layout/menu-dot';
import { PageDot } from '@/components/layout/page-dot';
import { markPageSeen, readPageSeen } from '@/lib/actions/user-brand-state';
import { autoAuditDots, opportunityDots, pickDot } from '@/lib/page-dots';
import type { PageSeenKey } from '@/lib/user-brand-state';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { isNoPlan } from '@/lib/billing/no-plan';
import {
  runAudit,
  runAuditsBulk,
  getAuditPages,
  getAuditHub,
  getAuditHubExtras,
  setOpportunityPrefs,
  setAuditPageWorkStatus,
  getAuditSettings,
  getAuditTemplates,
  saveAuditSettings,
  deleteAudit,
  type AutoAuditRun,
  type AuditTemplate,
  type AuditedPage,
  type AuditPageWorkStatus,
  type RecentAudit,
  type AuditOverview,
  type AuditOpportunities,
  type AuditOpportunity,
  type AuditQuota,
  type AuditTrend,
} from '@/lib/actions/audits';
import { barColor, pct, scoreColor, CATEGORY_META } from '@/components/audit/audit-report';
import { formatMonthDay, formatNumber } from '@/lib/format';
import { frictionFlow } from '@/lib/friction-events';
import { SiteTrustCard } from './_site-trust-card';
import { AuditPagesTable } from './_pages-table';
import { AuditPageBoard } from './_page-board';
import { BoardViewToggle } from '@/components/board/view-toggle';
import { parseAuditPageView, type AuditPageView } from '@/lib/audit/page-board';
import { writeUrlParams } from '@/lib/url-state';
import { mergePages, pruneSelection } from '@/lib/audit/merge-pages';
import { AuditBulkBar, ExportMenu } from './_bulk-bar';
import { AuditOverviewCards } from './_overview-cards';
import {
  OpportunitiesTable,
  opportunityAuditUrls,
  opportunityPagesToAudit,
} from './_opportunities-table';
import { AuditConfirmDialog, type PageToAudit } from './_audit-confirm-dialog';
import {
  OpportunityFilterChips,
  matchesFilter,
  type OpportunityFilter,
} from './_opportunity-filter';
import { AuditSettingsDialog } from './_settings-dialog';
import { AutoRunNotice } from './_auto-run-notice';
import { BatchProgress } from './_batch-progress';
import { nextBatch, type Batch } from '@/lib/audit/batch-progress';
import { EmptyPoolMessage } from './_quota-meter';
import { usePagesExport } from './_use-pages-export';
import { cn } from '@/lib/utils';
import { parseAuditTab, withAuditTab, type AuditTab } from './_list-tab';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { rangeChipLabel } from '@/lib/chat/page-context';
import { viewRows } from '@/lib/chat/page-view';
import { useRubricText } from '@/hooks/use-rubric-text';
import type { Brand } from '@/types';

// The chart library comes with the chart, not with the page.
const ScoreTrendChart = dynamic(() => import('./_charts').then((m) => m.ScoreTrendChart), {
  ssr: false,
  loading: () => <Skeleton className="h-[200px] w-full" />,
});

type RangePreset = '7d' | '30d' | '90d' | 'all';
const RANGE_PRESETS: readonly RangePreset[] = ['7d', '30d', '90d', 'all'];
const RANGE_DAYS: Record<RangePreset, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };

/** Pages one bulk request may audit (the server's BULK_AUDIT_MAX). */
const BULK_REQUEST_MAX = 50;

/** site_audit_run: Run audit, or the pages or opportunities picked, until the audits run. */
const SITE_AUDIT_RUN = frictionFlow('site_audit_run');

/**
 * The address Run audit starts with: the brand's primary domain, else its
 * first, from the brand list the app has already read. Empty for a brand
 * without a domain, so the field shows its placeholder.
 */
function brandAuditUrl(brand: Brand | undefined): string {
  const primary = brand?.domains?.find((d) => d.isPrimary) ?? brand?.domains?.[0];
  return primary?.domain ? `https://${primary.domain.replace(/^https?:\/\//, '')}` : '';
}

/**
 * A tab's count, as the mockup's small number beside its name; red, with the
 * reason to screen readers, while the latest auto-audit found critical issues.
 */
function TabCount({ count, critical = 0 }: { count: number; critical?: number }) {
  const t = useTranslations('audit.autoRun');
  return (
    <span
      data-critical={critical > 0 || undefined}
      className={cn(
        'text-xs font-normal tabular-nums',
        critical > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground',
      )}
    >
      {formatNumber(count)}
      {critical > 0 && (
        <span className="sr-only">{` · ${t('critical', { count: critical })}`}</span>
      )}
    </span>
  );
}

/** While audits run, the Pages list and the quota are read again this often. */
const RUNNING_POLL_MS = 10_000;

/** The most pages one read returns (the server's AUDIT_PAGES_MAX_LIMIT). */
const HUB_PAGES_MAX = 250;

// Score over time beside Category breakdown, as the mockup has them: the
// chart wider. One column below 1,024px.
const TREND_GRID = 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]';

function barClass(score: number | null): string {
  return barColor(score);
}

export default function SiteAuditPage() {
  const t = useTranslations('audit');
  const rubric = useRubricText();
  const router = useRouter();
  const { askOne, saySkipped } = useRecentAudit();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): Run audit, the bulk bars' Audit,
  // Pin, Exclude and Restore, and deleting a run open the upgrade dialog
  // instead; the settings open to read, and their Save asks too.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const tWork = useTranslations('prompts.workStatus');
  const caughtError = useCaughtErrorText();
  const serverError = useServerErrorText();

  // The field holds the open brand's own address, ready to run, from the
  // brand list already loaded (no read of its own). What the person types
  // stays while they're on that brand; another brand shows its own address.
  const brandUrl = useBrandStore((s) =>
    brandAuditUrl(s.brands.find((b) => b.id === s.activeBrandId)),
  );
  const [typed, setTyped] = useState<{ brandId: string | null; value: string } | null>(null);
  const url = typed && typed.brandId === activeBrandId ? typed.value : brandUrl;
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  // The Opportunities inbox (the Issues tab), the slowest read, comes after the page shows.
  const [oppsLoading, setOppsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [pages, setPages] = useState<AuditedPage[]>([]);
  const [pagesTotal, setPagesTotal] = useState(0);
  const [primaryHost, setPrimaryHost] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // The Pages list a page at a time: `pages` holds the rows read so far, from the first.
  const [pageSize, setPageSize] = usePageSize('ansvisor.audit.pageSize');
  const [listPage, setListPage] = useState(0);
  // A read that brought nothing new: the list isn't asked for more until it changes.
  const [listStuck, setListStuck] = useState(false);
  const [quota, setQuota] = useState<AuditQuota | null>(null);
  const [trend, setTrend] = useState<AuditTrend | null>(null);
  const [overview, setOverview] = useState<AuditOverview | null>(null);
  const [range, setRange] = useState<RangePreset>('30d');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // The bulk audit under way, or just done: "N of M done · about X min left", and This batch.
  const [batch, setBatch] = useState<Batch | null>(null);
  const [batchNow, setBatchNow] = useState(() => Date.now());
  // Pages lists only the batch's pages (read from the time its first audit started).
  const [thisBatchOnly, setThisBatchOnly] = useState(false);
  const [opps, setOpps] = useState<AuditOpportunities | null>(null);
  const [oppSelected, setOppSelected] = useState<Set<string>>(() => new Set());
  // Opportunities shown by why they're listed (customer priorities item 11).
  const [oppFilter, setOppFilter] = useState<OpportunityFilter>('all');
  // A bulk audit asks first (item 11): which pages, from where, and when it was asked.
  const [confirm, setConfirm] = useState<{
    pages: PageToAudit[];
    mode: 'notAudited' | 'picked';
    target: 'opportunities' | 'pages';
    at: number;
  } | null>(null);
  const [startingBulk, setStartingBulk] = useState(false);
  const [latestRun, setLatestRun] = useState<AutoAuditRun | null>(null);
  // The person's last looks (nav_seen's audit keys), for the dots: undefined
  // until read, null when they couldn't be.
  const [seen, setSeen] = useState<{ brandId: string; at: Record<string, string> | null } | null>(
    null,
  );
  // The brand whose Issues tab the person opened on this visit: its dot is gone.
  const [oppOpened, setOppOpened] = useState<string | null>(null);
  const dotViewer = useDotViewer();
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Pages › Group by template (SA-007): the templates, read while it's on.
  const [groupByTemplate, setGroupByTemplate] = useState(false);
  const [templates, setTemplates] = useState<AuditTemplate[] | null>(null);
  const { exporting, exportAll, exportPages } = usePagesExport(activeBrandId);
  // Capture "now" once (impure call belongs in a lazy initializer, not render).
  const [nowMs] = useState(() => Date.now());
  // The tab the address names (?tab=pages, the auto-audit e-mail's link;
  // ?tab=issues) opens on the brand the page opened with; Overview otherwise.
  const searchParams = useSearchParams();
  const [tab, setTab] = useState<AuditTab>(
    () => parseAuditTab(searchParams.get('tab')) ?? 'overview',
  );
  // A link to another of its tabs while the page is open (the menu's Pages
  // or Issues) changes only the address: the tab shown follows it, and
  // opening Issues clears its dot, as its tab does. Adjust-state-during-render.
  const addressTab = parseAuditTab(searchParams.get('tab')) ?? 'overview';
  const [linkedTab, setLinkedTab] = useState(addressTab);
  if (linkedTab !== addressTab) {
    setLinkedTab(addressTab);
    setTab(addressTab);
    if (addressTab === 'issues') setOppOpened(activeBrandId ?? null);
  }
  // The Pages tab's list, or its Board (?view=board): one column per work status.
  const [pageView, setPageView] = useState<AuditPageView>(() =>
    parseAuditPageView(searchParams.get('view')),
  );
  const showPageView = (next: AuditPageView) => {
    setPageView(next);
    writeUrlParams({ view: next }, { view: 'list' });
  };
  // Goes up with each read of the Pages list, for the Board to read again.
  const [pagesRead, setPagesRead] = useState(0);

  const refetch = () => setRefreshKey((k: number) => k + 1);

  // The rows per page for the reads that must not start over when it changes.
  const sizeRef = useRef(pageSize);
  useEffect(() => {
    sizeRef.current = pageSize;
  }, [pageSize]);

  // Issues is the Opportunities inbox: left out only once it couldn't be read,
  // and Overview shows in its place.
  const issuesShown = oppsLoading || opps !== null;
  const shownTab: AuditTab = tab === 'issues' && !issuesShown ? 'overview' : tab;

  // The Issues tab shown keeps this look for the next visit's dot, once the
  // last one was read.
  const seenBrand = seen?.brandId ?? null;
  useEffect(() => {
    if (!activeBrandId || shownTab !== 'issues' || seenBrand !== activeBrandId) return;
    markPageSeen(activeBrandId, 'audit/opportunities').catch(() => {});
  }, [activeBrandId, shownTab, seenBrand]);

  // The last look at each part, for its dot: undefined until read or when it couldn't be.
  const seenAt = (key: PageSeenKey) =>
    seen && seen.brandId === activeBrandId && seen.at ? (seen.at[key] ?? null) : undefined;
  const autoDot = pickDot(
    autoAuditDots({ run: latestRun, auto: quota?.auto ?? null, seenAt: seenAt('audit/auto') }),
    dotViewer,
  );
  const oppDot =
    oppOpened === activeBrandId
      ? null
      : pickDot(
          opportunityDots({
            audits: (opps?.opportunities ?? [])
              .filter((o) => o.reasons.length > 0)
              .map((o) => o.lastAudit?.at ?? null),
            run:
              latestRun?.status === 'completed'
                ? { finishedAt: latestRun.finishedAt, fixed: latestRun.compare?.fixed ?? 0 }
                : null,
            seenAt: seenAt('audit/opportunities'),
          }),
          dotViewer,
        );

  // The address follows the tab shown, so it can be shared or reopened.
  const showTab = (next: AuditTab) => {
    // Opening Issues clears its dot.
    if (next === 'issues') setOppOpened(activeBrandId ?? null);
    setTab(next);
    window.history.replaceState(null, '', withAuditTab(window.location.href, next));
  };

  // From the Overview's strip and cards: the tab, scrolled to its top.
  const tabsRef = useRef<HTMLDivElement>(null);
  const openTab = (next: AuditTab) => {
    showTab(next);
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // The run notice's View pages: the Pages list, latest audits first, so the
  // run's pages lead it (tagged Auto).
  const showPages = () => openTab('pages');
  // Overview's Run audit: the Pages tab, with its address field ready to type in.
  const focusField = useRef(false);
  const openRunAudit = () => {
    focusField.current = true;
    showTab('pages');
  };
  const showIssues = () => openTab('issues');

  // Another brand starts on Overview, with its own address in the field.
  const brandRef = useRef(activeBrandId);
  useEffect(() => {
    if (!activeBrandId) return;
    const previous = brandRef.current;
    brandRef.current = activeBrandId;
    // The store may only know the brand after the first render: that's the one it opened with.
    if (previous === null || previous === activeBrandId) return;
    setTyped(null);
    setTab('overview');
    window.history.replaceState(null, '', withAuditTab(window.location.href, 'overview'));
  }, [activeBrandId]);

  // Load the hub first: the audited pages, the quota, the trend, the cards
  // and the latest auto-audit run, in one request, and show the page. The
  // Opportunities inbox (the Issues tab), the slowest read (about 7 s on
  // production, 2026-11-29), follows; until it's in, the Issues tab keeps its
  // skeleton. Server actions run one at a time, so the page's own reads go
  // first and the visit's bookkeeping after them.
  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    // A selection belongs to the brand it was made on.
    setSelected(new Set());
    setOppSelected(new Set());
    setOppFilter('all');
    setBatch(null);
    setThisBatchOnly(false);
    setListPage(0);
    setListStuck(false);
    setOpps(null);
    setLatestRun(null);
    setOppsLoading(true);
    (async () => {
      try {
        const hub = await getAuditHub(activeBrandId, Math.min(sizeRef.current, HUB_PAGES_MAX));
        if (cancelled) return;
        setPages(hub.pages.pages);
        setPagesTotal(hub.pages.total);
        setPrimaryHost(hub.pages.primaryHost);
        applyRunning(hub.pages.running);
        setQuota(hub.quota);
        setTrend(hub.trend);
        setOverview(hub.overview);
        setLatestRun(hub.latestRun);
      } catch (err) {
        console.error('Failed to load audit hub data:', err);
        if (!cancelled) {
          const msg = caughtError(err, t('failed'));
          setError(msg);
          toast.error(msg);
          setOppsLoading(false);
        }
        return;
      } finally {
        if (!cancelled) setLoading(false);
      }
      // Read before this visit is kept: the dots compare with the visit before.
      readPageSeen(activeBrandId)
        .catch(() => null)
        .then((at) => {
          if (cancelled) return;
          setSeen({ brandId: activeBrandId, at });
          markPageSeen(activeBrandId, 'audit/auto').catch(() => {});
        });
      try {
        const extras = await getAuditHubExtras(activeBrandId);
        if (cancelled) return;
        setOpps(extras.opportunities);
      } catch (err) {
        // Without the inbox the Overview and Pages still show (Issues is left out).
        console.error('Failed to load the Site Audit opportunities:', err);
      } finally {
        if (!cancelled) setOppsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeBrandId, refreshKey, t, caughtError]);

  useEffect(() => {
    if (!groupByTemplate || !activeBrandId) return;
    let cancelled = false;
    getAuditTemplates(activeBrandId)
      .then((next) => {
        if (!cancelled) setTemplates(next);
      })
      .catch((err) => {
        console.error('Failed to load the page templates:', err);
        if (!cancelled) {
          toast.error(serverError(err, t('pages.templatesFailed')));
          setGroupByTemplate(false);
        }
      });
    return () => {
      cancelled = true;
      setTemplates(null);
    };
  }, [groupByTemplate, activeBrandId, refreshKey, t, serverError]);

  // Without an active plan the quota reads 0 of 0: not used up. Run audit
  // stays clickable, and opens the plan dialog.
  const quotaExhausted =
    quota !== null && !isNoPlan(quota, isLocked) && quota.limit !== -1 && quota.remaining <= 0;

  // Trend points within the selected range (oldest → newest).
  const rangePoints = useMemo(() => {
    const points = trend?.points ?? [];
    const days = RANGE_DAYS[range];
    if (days === null) return points;
    const cutoff = nowMs - days * 24 * 60 * 60 * 1000;
    return points.filter((p) => new Date(p.createdAt).getTime() >= cutoff);
  }, [trend, range, nowMs]);

  // Collapse to one point per calendar day (the latest audit that day) so the
  // x-axis doesn't repeat identical date labels when a page is audited several
  // times in a day. rangePoints is ascending, so the last write per day wins.
  const dailyPoints = useMemo(() => {
    const byDay = new Map<string, (typeof rangePoints)[number]>();
    for (const p of rangePoints) {
      const date = new Date(p.createdAt);
      const localDay = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-');

      byDay.set(localDay, p);
    }
    return [...byDay.values()];
  }, [rangePoints]);

  const chartData = dailyPoints
    .filter((p) => p.totalScore !== null)
    .map((p) => ({
      date: formatMonthDay(p.createdAt),
      score: pct(p.totalScore) ?? 0,
    }));

  const trendRef = useRef<HTMLDivElement>(null);
  const latestPoint = dailyPoints[dailyPoints.length - 1] ?? null;
  const delta =
    dailyPoints.length >= 2
      ? (pct(dailyPoints[dailyPoints.length - 1].totalScore) ?? 0) -
        (pct(dailyPoints[0].totalScore) ?? 0)
      : null;

  // POST returns immediately with a running row (the page's own, when one
  // runs already); navigate to its detail page, which polls until the audit
  // completes. A page audited minutes ago asks first: Open it or Audit again.
  const startAudit = async (brandId: string, target: string, force = false) => {
    setRunning(true);
    try {
      const started = force
        ? await runAudit(brandId, target, { force: true })
        : await runAudit(brandId, target);
      if (started.recent) {
        setRunning(false);
        askOne(started.recent, () => void startAudit(brandId, target, true));
        return;
      }
      SITE_AUDIT_RUN.completed();
      router.push(`/dashboard/audit/${started.audit.id}`);
    } catch (err) {
      SITE_AUDIT_RUN.failed();
      toast.error(caughtError(err, t('failed')));
      setRunning(false);
    }
  };

  const handleRun = guard(
    async () => {
      if (!activeBrandId) {
        toast.error(t('noBrand'));
        return;
      }
      if (!url.trim()) {
        toast.error(t('urlRequired'));
        return;
      }
      SITE_AUDIT_RUN.started();
      await startAudit(activeBrandId, url.trim());
    },
    { action: tActions('runAudit') },
  );

  // The reads that follow a bulk audit say how many audits still run; the
  // batch is what they add up to (lib/audit/batch-progress.ts). The ref gives
  // the polling timer the batch's start, which its closure would hold stale.
  const sinceRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    sinceRef.current = thisBatchOnly && batch ? batch.since : undefined;
  }, [thisBatchOnly, batch]);
  const applyRunning = (running: { count: number; since: string | null } | undefined) => {
    if (!running) return;
    const now = Date.now();
    setBatchNow(now);
    setBatch((prev) => nextBatch(prev, running, now));
  };

  // This batch on or off: the Pages list is read again, from the batch's
  // start or in full. Selected pages stay selected, kept by page key.
  const showBatchOnly = async (on: boolean) => {
    if (!activeBrandId) return;
    const since = on && batch ? batch.since : undefined;
    sinceRef.current = since;
    setThisBatchOnly(on);
    setLoadingMore(true);
    try {
      const res = await getAuditPages(activeBrandId, 0, Math.min(pageSize, HUB_PAGES_MAX), since);
      setListPage(0);
      setListStuck(false);
      setPages(res.pages);
      setPagesTotal(res.total);
      setPrimaryHost(res.primaryHost);
      setPagesRead((n) => n + 1);
      applyRunning(res.running);
      if (on) showTab('pages');
    } catch (err) {
      sinceRef.current = undefined;
      setThisBatchOnly(false);
      toast.error(err instanceof Error ? err.message : t('failed'));
    } finally {
      setLoadingMore(false);
    }
  };

  // The list's page shown. A page past the last one (audits deleted) is the last.
  const listPages = Math.max(1, Math.ceil(pagesTotal / pageSize));
  const listPageShown = Math.min(listPage, listPages - 1);
  const listStart = listPageShown * pageSize;
  const listEnd = Math.min(listStart + pageSize, pagesTotal);
  const pagesShown = useMemo(
    () => pages.slice(listStart, listStart + pageSize),
    [pages, listStart, pageSize],
  );

  // The rows the page shown still lacks are read once the list is open, after
  // the ones held, and appended. Dedupe by page: a page audited since the first read moves to
  // the top and shifts offsets by one. A read that adds none ends it, so a
  // list that shrank meanwhile isn't asked for again and again.
  const lacking =
    shownTab === 'pages' && !loading && !error && !listStuck && pages.length < listEnd;
  const readingRef = useRef(false);
  useEffect(() => {
    if (!lacking || !activeBrandId || loadingMore || readingRef.current) return;
    readingRef.current = true;
    const since = sinceRef.current;
    const from = pages.length;
    setLoadingMore(true);
    getAuditPages(activeBrandId, from, Math.min(listEnd - from, HUB_PAGES_MAX), since)
      .then((next) => {
        // Another brand's list, or This batch, was opened meanwhile.
        if (brandRef.current !== activeBrandId || sinceRef.current !== since) return;
        const held = new Set(pages.map((p) => p.key));
        const added = next.pages.filter((p) => !held.has(p.key));
        if (added.length === 0) setListStuck(true);
        setPages((current) => {
          const seen = new Set(current.map((p) => p.key));
          return [...current, ...next.pages.filter((p) => !seen.has(p.key))];
        });
        setPagesTotal(next.total);
      })
      .catch((err) => {
        setListStuck(true);
        toast.error(caughtError(err, t('failed')));
      })
      .finally(() => {
        readingRef.current = false;
        setLoadingMore(false);
      });
  }, [lacking, activeBrandId, loadingMore, pages, listEnd, t, caughtError]);

  const showListPage = (next: number) => {
    setListStuck(false);
    setListPage(next);
    tabsRef.current?.scrollIntoView({ block: 'start' });
  };
  const changePageSize = (size: number) => {
    setListStuck(false);
    setPageSize(size);
    setListPage(0);
  };

  // Read the pages shown, the quota and the trend again, in place: the table
  // stays up with its open histories and every row loaded so far, the rows
  // patched where they are (by page key) rather than the list replaced. The
  // selection is kept by key, outside the paged rows; only pages now running
  // (or gone) leave it.
  const shownRef = useRef(0);
  useEffect(() => {
    shownRef.current = pages.length;
  }, [pages.length]);
  const reloadInPlace = async (brandId: string) => {
    const shown = Math.max(shownRef.current, sizeRef.current);
    const since = sinceRef.current;
    const hub = await getAuditHub(brandId, Math.min(shown, HUB_PAGES_MAX), since);
    const data = hub.pages;
    // The hub reads the first rows only; the rest of what's shown is read in chunks.
    let fresh = data.pages;
    while (shown > HUB_PAGES_MAX && fresh.length < Math.min(shown, data.total)) {
      const more = await getAuditPages(
        brandId,
        fresh.length,
        Math.min(HUB_PAGES_MAX, shown - fresh.length),
        since,
      );
      if (more.pages.length === 0) break;
      fresh = [...fresh, ...more.pages];
    }
    // With This batch on, the read covers the batch only, so it can't say a
    // page outside it is gone: rows and selection are kept as they are.
    const complete = !since && fresh.length >= data.total;
    setPages((current) => mergePages(current, fresh, complete));
    setPagesTotal(data.total);
    setPrimaryHost(data.primaryHost);
    setPagesRead((n) => n + 1);
    applyRunning(data.running);
    setQuota(hub.quota);
    setTrend(hub.trend);
    setOverview(hub.overview);
    setSelected((prev) => pruneSelection(prev, fresh, complete));

    const { opportunities: op, latestRun: run } = await getAuditHubExtras(brandId);
    setOpps(op);
    setLatestRun(run);
    const oppSelectable = new Set(
      (op?.opportunities ?? []).filter((o) => !o.running).map((o) => o.key),
    );
    setOppSelected((prev) => new Set([...prev].filter((key) => oppSelectable.has(key))));
  };

  // Deleting a run can change its page's score, status or trend, or remove
  // the page.
  const handleDelete = async (id: string) => {
    if (!activeBrandId) return;
    try {
      await deleteAudit(id);
      await reloadInPlace(activeBrandId);
    } catch (err) {
      toast.error(caughtError(err, t('failed')));
    }
  };

  // A page's work status shows at once, in the list and on the Board, and
  // goes back if it isn't saved; whether it was is returned for the Board.
  const handleWorkStatus = guard(
    async (page: AuditedPage, workStatus: AuditPageWorkStatus | null): Promise<boolean> => {
      if (!activeBrandId) return false;
      const show = (status: AuditPageWorkStatus | null) =>
        setPages((current) =>
          current.map((p) => (p.key === page.key ? { ...p, workStatus: status } : p)),
        );
      show(workStatus);
      try {
        await setAuditPageWorkStatus(activeBrandId, [page.url], workStatus);
        return true;
      } catch (err) {
        show(page.workStatus ?? null);
        toast.error(serverError(err, tWork('updateFailed')));
        return false;
      }
    },
    { action: tActions('setWorkStatus') },
  );

  const handleSelect = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  const selectedPages = pages.filter((p) => selected.has(p.key));

  // The Board follows the list's This batch filter.
  const listSince = thisBatchOnly && batch ? batch.since : undefined;
  const pageViewToggle = (
    <BoardViewToggle
      view={pageView}
      onChange={showPageView}
      label={t('board.viewLabel')}
      labels={{ list: t('board.view.list'), board: t('board.view.board') }}
      actionPrefix="audit.view"
    />
  );

  // Start audits of the pages, BULK_REQUEST_MAX a request (a template's
  // pages can pass one request's limit). Pages audited minutes ago aren't
  // started: a notice says so, with Audit again.
  const auditUrls = async (brandId: string, urls: string[], force = false) => {
    let started = 0;
    const recent: RecentAudit[] = [];
    for (let i = 0; i < urls.length; i += BULK_REQUEST_MAX) {
      const chunk = urls.slice(i, i + BULK_REQUEST_MAX);
      const result = force
        ? await runAuditsBulk(brandId, chunk, { force: true })
        : await runAuditsBulk(brandId, chunk);
      started += result.started;
      recent.push(...result.recent);
    }
    if (started > 0) toast.success(t('bulk.started', { count: started }));
    saySkipped(recent, async () => {
      try {
        await auditUrls(
          brandId,
          recent.flatMap((r) => (r.url ? [r.url] : [])),
          true,
        );
        await reloadInPlace(brandId);
      } catch (err) {
        toast.error(caughtError(err, t('failed')));
      }
    });
  };

  // Re-audit on the Pages tab: asks first, with the pages audited this week.
  const confirmReaudit = () =>
    setConfirm({
      pages: selectedPages.map((p) => ({ url: p.url, path: p.path, lastAuditAt: p.lastAuditedAt })),
      mode: 'picked',
      target: 'pages',
      at: Date.now(),
    });

  const handleBulkReaudit = async (urls: string[]) => {
    if (!activeBrandId || urls.length === 0) return;
    setStartingBulk(true);
    SITE_AUDIT_RUN.started();
    try {
      await auditUrls(activeBrandId, urls);
      SITE_AUDIT_RUN.completed();
      setSelected(new Set());
      setConfirm(null);
      await reloadInPlace(activeBrandId);
    } catch (err) {
      SITE_AUDIT_RUN.failed();
      toast.error(caughtError(err, t('failed')));
    } finally {
      setStartingBulk(false);
    }
  };

  // While any page is being audited, follow it until its run ends.
  const handleOppSelect = (keys: string[], on: boolean) =>
    setOppSelected((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  // The rows the filter shows; one with none left (the list read again) shows them all.
  const filteredOpps = (opps?.opportunities ?? []).filter((o) => matchesFilter(o, oppFilter));
  const filterShown: OpportunityFilter = filteredOpps.length > 0 ? oppFilter : 'all';
  const shownOpps = filterShown === oppFilter ? filteredOpps : (opps?.opportunities ?? []);
  // Only rows on screen go to the bulk bar: a filter hides the others' ticks.
  const selectedOpps = shownOpps.filter((o) => oppSelected.has(o.key));
  // Pages audited's link: Issues, on the pages without a current audit.
  const showNotAudited = () => {
    setOppFilter('notAudited');
    openTab('issues');
  };

  const oppAuditUrls = opportunityAuditUrls(selectedOpps);
  // Pin and Exclude by page; a template is excluded by its pattern (SA-007).
  const selectedOppUrls = selectedOpps.flatMap((o) => (!o.template && o.url ? [o.url] : []));
  const selectedTemplates = selectedOpps.filter((o) => o.template).map((o) => o.path);

  // Audit selected, and Not audited's Audit all: ask first, most valuable first.
  const confirmOpps = (rows: AuditOpportunity[], mode: 'notAudited' | 'picked') =>
    setConfirm({
      pages: opportunityPagesToAudit(rows.filter((o) => !o.running)),
      mode,
      target: 'opportunities',
      at: Date.now(),
    });

  const handleAuditOpps = async (urls: string[]) => {
    if (!activeBrandId || urls.length === 0) return;
    setStartingBulk(true);
    SITE_AUDIT_RUN.started();
    try {
      await auditUrls(activeBrandId, urls);
      SITE_AUDIT_RUN.completed();
      setOppSelected(new Set());
      setConfirm(null);
      await reloadInPlace(activeBrandId);
    } catch (err) {
      SITE_AUDIT_RUN.failed();
      toast.error(caughtError(err, t('failed')));
    } finally {
      setStartingBulk(false);
    }
  };

  // Pin, exclude or restore pages, then read the inbox again. Excluding can
  // be undone from its toast.
  const savePrefs = async (
    urls: string[],
    state: 'pinned' | 'excluded' | null,
    message: string,
    undo?: () => void,
  ) => {
    if (!activeBrandId || urls.length === 0) return;
    try {
      await setOpportunityPrefs(activeBrandId, urls, state);
      setOppSelected(new Set());
      toast.success(
        message,
        undo ? { action: { label: t('opportunities.undo'), onClick: undo } } : undefined,
      );
      await reloadInPlace(activeBrandId);
    } catch (err) {
      console.error('Failed to update the opportunities:', err);
      toast.error(serverError(err, t('opportunities.prefsFailed')));
    }
  };

  const selectedPagesOpps = selectedOpps.filter((o) => !o.template);
  const allPinned = selectedPagesOpps.length > 0 && selectedPagesOpps.every((o) => o.pinned);
  const handlePin = () => {
    const urls = selectedOppUrls;
    return allPinned
      ? savePrefs(urls, null, t('opportunities.unpinnedToast', { count: urls.length }))
      : savePrefs(urls, 'pinned', t('opportunities.pinnedToast', { count: urls.length }));
  };

  // Excluding a template adds its pattern ("/blog/*") to the brand's exclude
  // patterns, so its pages leave the inbox too; Undo puts the patterns back.
  const savePatterns = async (patterns: string[], message: string, undo?: () => void) => {
    if (!activeBrandId) return;
    try {
      await saveAuditSettings(activeBrandId, { excludePatterns: patterns });
      setOppSelected(new Set());
      toast.success(
        message,
        undo ? { action: { label: t('opportunities.undo'), onClick: undo } } : undefined,
      );
      await reloadInPlace(activeBrandId);
    } catch (err) {
      toast.error(caughtError(err, t('opportunities.prefsFailed')));
    }
  };
  const excludeTemplates = async (templates: string[]) => {
    if (!activeBrandId) return;
    let before: string[];
    try {
      before = (await getAuditSettings(activeBrandId)).excludePatterns;
    } catch (err) {
      toast.error(caughtError(err, t('opportunities.prefsFailed')));
      return;
    }
    await savePatterns(
      [...new Set([...before, ...templates])],
      t('opportunities.templateExcludedToast', { count: templates.length, template: templates[0] }),
      () => void savePatterns(before, t('opportunities.templateRestoredToast')),
    );
  };
  const handleExclude = async () => {
    const urls = selectedOppUrls;
    const templates = selectedTemplates;
    if (templates.length > 0) await excludeTemplates(templates);
    if (urls.length === 0) return;
    await savePrefs(
      urls,
      'excluded',
      t('opportunities.excludedToast', { count: urls.length }),
      () => void savePrefs(urls, null, t('opportunities.restoredToast', { count: urls.length })),
    );
  };
  const handleRestore = (urls: string[]) =>
    savePrefs(urls, null, t('opportunities.restoredToast', { count: urls.length }));

  const anyRunning =
    pages.some((p) => p.status === 'running') || (opps?.opportunities ?? []).some((o) => o.running);
  useEffect(() => {
    if (!anyRunning || !activeBrandId) return;
    // A read can take longer than the interval: the next one waits for it
    // rather than queueing behind it.
    let reading = false;
    const timer = setInterval(() => {
      if (reading) return;
      reading = true;
      reloadInPlace(activeBrandId)
        .catch((err) => console.error('Failed to refresh the audited pages:', err))
        .finally(() => {
          reading = false;
        });
    }, RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [anyRunning, activeBrandId]);

  // Chat's side panel sees the page (the owner's plan of 2026-11-16, step 9): its trend's range,
  // the tab open, and once read its rows as the list shows them, each by the Site Audit it
  // opens (a page not audited yet has none, and no read takes it).
  const tChatRange = useTranslations('chatPanel.range');
  useChatPageContext(
    activeBrandId
      ? {
          pageName: t('title'),
          dateRange: {
            from: range,
            to: null,
            label: rangeChipLabel(range, {}, (key, values) => tChatRange(key, values)),
          },
          view: {
            tab: shownTab,
            ...(shownTab === 'pages' && !loading
              ? {
                  rows: viewRows(pagesShown, (page) => ({
                    ref: page.auditId,
                    label: page.url,
                  })),
                  total: pagesTotal,
                }
              : shownTab === 'issues' && opps
                ? {
                    rows: viewRows(shownOpps, (o) => ({
                      ref: o.lastAudit?.auditId,
                      label: o.title || o.url || o.path,
                    })),
                  }
                : {}),
          },
        }
      : null,
  );

  if (!activeBrandId) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <p className="text-muted-foreground">{t('noBrand')}</p>
      </div>
    );
  }

  // The latest auto-audit's critical issues: the Issues count turns red.
  const criticalIssues = latestRun?.status === 'completed' ? latestRun.criticalIssues : 0;
  const issuesCount = opps?.opportunities.length ?? 0;
  // Nothing audited and nothing to audit yet: the first-run card on Overview.
  const firstRun =
    !loading &&
    !oppsLoading &&
    !error &&
    pages.length === 0 &&
    issuesCount === 0 &&
    (opps?.excluded.length ?? 0) === 0;

  // Nothing audited yet: the address field is on Overview too, as the first thing to do.
  const neverAudited = !loading && !error && pagesTotal === 0 && !thisBatchOnly;
  const fieldShown = shownTab === 'pages' || (shownTab === 'overview' && neverAudited);

  const errorCard = error && (
    <Card className="border-destructive/50 bg-destructive/5">
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        <AlertCircle className="h-8 w-8 text-destructive" />
        <div className="text-base font-semibold">{t('failed')}</div>
        <p className="max-w-md text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={refetch}>
          <RefreshCw className="me-2 h-4 w-4" />
          {t('retry')}
        </Button>
      </CardContent>
    </Card>
  );

  // A list's place while it is read.
  const listSkeleton = (
    <Card data-testid="audit-list-skeleton">
      <CardHeader>
        <Skeleton className="h-5 w-32" />
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between border-b py-2.5 last:border-b-0"
          >
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </CardContent>
    </Card>
  );

  return (
    <CardImageScope range={rangeChipLabel(range, {}, (key, values) => tChatRange(key, values))}>
      <div className="space-y-4">
        <HeaderWithAiUsage>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
            <p className="text-sm text-muted-foreground">{t('description')}</p>
          </div>
        </HeaderWithAiUsage>
        <AuditConfirmDialog
          // Each asking starts over, Leave out the recent ones as its kind starts it.
          key={confirm?.at}
          pages={confirm?.pages ?? null}
          mode={confirm?.mode ?? 'picked'}
          ordered={confirm?.target === 'pages' ? 'shown' : 'value'}
          staleDays={opps?.staleDays ?? 90}
          quota={quota}
          starting={startingBulk}
          now={confirm?.at ?? nowMs}
          onConfirm={(urls) =>
            void (confirm?.target === 'pages' ? handleBulkReaudit(urls) : handleAuditOpps(urls))
          }
          onOpenChange={(open) => !open && setConfirm(null)}
        />
        <AuditSettingsDialog
          brandId={activeBrandId}
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          canManage={canManage}
          onSaved={() =>
            void reloadInPlace(activeBrandId).catch((err) =>
              console.error('Failed to refresh after saving the settings:', err),
            )
          }
          schedule={quota?.auto ?? null}
          latestRun={latestRun}
          now={new Date(nowMs)}
        />

        <Tabs
          ref={tabsRef}
          value={shownTab}
          onValueChange={(v) => showTab(v as AuditTab)}
          className="scroll-mt-24 gap-4"
        >
          {/* The tabs, and at their row's right the trend's range (Overview's
            only) and the settings, an icon named on hover (the redesign's header). */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <TabsList
              variant="area"
              aria-label={t('lists.label')}
              className="max-w-full justify-start overflow-x-auto"
            >
              <TabsTrigger value="overview" data-tab="overview">
                {t('lists.overview')}
              </TabsTrigger>
              <TabsTrigger
                value="pages"
                data-tab="pages"
                data-empty={!loading && pagesTotal === 0 ? '' : undefined}
              >
                {t('lists.pages')}
                {!loading && !error && <TabCount count={pagesTotal} />}
              </TabsTrigger>
              {issuesShown && (
                <TabsTrigger value="issues" data-tab="issues">
                  {t('lists.issues')}
                  <PageDot dot={oppDot} />
                  {opps && <TabCount count={issuesCount} critical={criticalIssues} />}
                </TabsTrigger>
              )}
            </TabsList>
            <div data-slot="audit-actions" className="flex flex-wrap items-center gap-2">
              {shownTab === 'overview' && (
                <>
                  {!neverAudited && (
                    <Button
                      size="sm"
                      data-action="audit.open_run"
                      className="h-8 px-3"
                      onClick={openRunAudit}
                    >
                      {t('runAudit')}
                    </Button>
                  )}
                  <DateRangeFilter
                    value={range}
                    presets={RANGE_PRESETS}
                    onChange={setRange}
                    // Nothing to range over yet.
                    disabled={!loading && !trend?.points.length}
                    labelHidden
                    action="audit.range"
                  />
                  <span aria-hidden className="mx-1 h-[22px] w-px bg-border" />
                </>
              )}
              <HeaderIconAction label={t('settings.title')}>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t('settings.title')}
                  data-action="audit.settings"
                  className="shrink-0 text-muted-foreground"
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings2 className="h-4 w-4" />
                </Button>
              </HeaderIconAction>
            </div>
          </div>

          {/* Run audit, on Pages; Overview has it until a page is audited, then a button to it. */}
          {fieldShown && (
            <div
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
              data-guide="audit-run"
              data-busy={running || undefined}
            >
              <div className="relative min-w-0 flex-1">
                <LinkIcon
                  aria-hidden
                  className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={(field: HTMLInputElement | null) => {
                    if (!field || !focusField.current) return;
                    focusField.current = false;
                    field.focus();
                    field.select();
                  }}
                  type="url"
                  inputMode="url"
                  placeholder="https://example.com/page"
                  aria-label={t('urlAria')}
                  value={url}
                  onChange={(e) => setTyped({ brandId: activeBrandId, value: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && !running && !quotaExhausted && handleRun()}
                  disabled={running}
                  className="h-10 ps-9"
                />
              </div>
              {/* The Audits this month card shows what's left; here only why Run is off. */}
              {quotaExhausted && !(quota.auto?.reserved ?? 0) && (
                <span className="shrink-0 text-xs tabular-nums text-destructive">
                  {quota.remaining}/{quota.limit} {t('auditsLeft')}
                </span>
              )}
              <Button
                onClick={handleRun}
                disabled={running || quotaExhausted}
                data-action="audit.run"
                className="h-10 shrink-0 px-4"
              >
                {running ? (
                  <>
                    <Loader2 className="me-2 h-4 w-4 animate-spin" />
                    {t('running')}
                  </>
                ) : (
                  t('runAudit')
                )}
              </Button>
            </div>
          )}
          {/* The user's share is used, the runs' isn't (spec §4.4). */}
          <EmptyPoolMessage quota={quota} onOpenSettings={() => setSettingsOpen(true)} />

          {/* A bulk audit's progress, on every tab: N of M done, the time left, and This batch */}
          {batch && (
            <BatchProgress
              batch={batch}
              now={batchNow}
              thisBatch={thisBatchOnly}
              onToggleThisBatch={() => void showBatchOnly(!thisBatchOnly)}
              onDismiss={() => {
                setBatch(null);
                if (thisBatchOnly) void showBatchOnly(false);
              }}
            />
          )}

          <TabsContent value="overview" className="space-y-4">
            {errorCard || (
              <>
                {/* The latest auto-audit run and the next (SA-006), with View issues */}
                <AutoRunNotice
                  key={activeBrandId}
                  brandId={activeBrandId}
                  run={latestRun}
                  auto={quota?.auto ?? null}
                  now={new Date(nowMs)}
                  loading={loading}
                  onViewPages={showPages}
                  onViewIssues={issuesCount > 0 ? showIssues : undefined}
                  dot={autoDot}
                  onSetUp={canManage ? () => setSettingsOpen(true) : undefined}
                />

                {/* KPI cards, as in the v2 mockup (SA-018) */}
                {(loading || overview) && (
                  <AuditOverviewCards
                    overview={loading ? null : overview}
                    quota={quota}
                    now={new Date(nowMs)}
                    coverage={opps?.coverage ?? null}
                    staleDays={opps?.staleDays}
                    onShowNotAudited={showNotAudited}
                    onOpenSettings={() => setSettingsOpen(true)}
                  />
                )}

                {/* While the hub loads, the trend cards' place, line for line, so
                  nothing below moves when they fill in */}
                {loading && (
                  <div aria-hidden data-testid="audit-trend-skeleton" className={TREND_GRID}>
                    <Card>
                      <CardHeader>
                        <div className="flex h-6 items-center">
                          <Skeleton className="h-4 w-32" />
                        </div>
                        <div className="flex h-4 items-center">
                          <Skeleton className="h-3 w-24" />
                        </div>
                      </CardHeader>
                      <CardContent>
                        <div className="mb-2 flex h-9 items-center">
                          <Skeleton className="h-7 w-20" />
                        </div>
                        <Skeleton className="h-[200px] w-full" />
                      </CardContent>
                    </Card>
                    <Card>
                      <CardHeader>
                        <div className="flex h-6 items-center">
                          <Skeleton className="h-4 w-36" />
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {CATEGORY_META.map((cat) => (
                          <div key={cat.key}>
                            <div className="mb-1 flex h-4 items-center">
                              <Skeleton className="h-3 w-24" />
                            </div>
                            <Skeleton className="h-1.5 w-full rounded-full" />
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  </div>
                )}

                {/* Primary-domain score trend, and its category breakdown */}
                {!loading && trend && trend.points.length > 0 && (
                  <div className={TREND_GRID}>
                    <Card data-testid="audit-score-trend">
                      <CardHeader>
                        <div className="flex items-center justify-between gap-2">
                          <CardTitle className="font-semibold">{t('scoreOverTime')}</CardTitle>
                          <CardImage
                            card="audit-score"
                            chartRef={chartData.length >= 2 ? trendRef : undefined}
                          />
                        </div>
                        {trend.primaryDomain && (
                          <p className="text-xs text-muted-foreground">{trend.primaryDomain}</p>
                        )}
                      </CardHeader>
                      <CardContent>
                        <div className="mb-2 flex items-baseline gap-2">
                          <span
                            className={cn(
                              'text-3xl font-bold tabular-nums',
                              scoreColor(latestPoint?.totalScore ?? null),
                            )}
                          >
                            {latestPoint ? (pct(latestPoint.totalScore) ?? '—') : '—'}
                          </span>
                          <span className="text-sm text-muted-foreground">/100</span>
                          {delta !== null && (
                            <span
                              className={cn(
                                'inline-flex items-center gap-0.5 text-xs font-medium',
                                delta > 0
                                  ? 'text-green-600 dark:text-green-400'
                                  : delta < 0
                                    ? 'text-destructive'
                                    : 'text-muted-foreground',
                              )}
                            >
                              {delta > 0 ? (
                                <TrendingUp className="h-3.5 w-3.5" />
                              ) : delta < 0 ? (
                                <TrendingDown className="h-3.5 w-3.5" />
                              ) : null}
                              {delta > 0 ? '+' : ''}
                              {delta} {t('inRange')}
                            </span>
                          )}
                        </div>
                        {chartData.length >= 2 ? (
                          <div ref={trendRef}>
                            <ScoreTrendChart
                              data={chartData}
                              score={latestPoint?.totalScore ?? null}
                            />
                          </div>
                        ) : (
                          <div className="flex h-[200px] items-center justify-center text-center text-sm text-muted-foreground">
                            {t('trendNeedsMore')}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* Category breakdown (latest point in range) */}
                    <Card data-testid="audit-category-breakdown">
                      <CardHeader>
                        <div className="flex items-center justify-between gap-2">
                          <CardTitle className="font-semibold">{t('categoryBreakdown')}</CardTitle>
                          <CardImage card="audit-categories" />
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {CATEGORY_META.map((cat) => {
                          const cs = latestPoint?.categoryScores?.[cat.key];
                          const score = cs?.score ?? null;
                          const p = pct(score);
                          return (
                            <div key={cat.key}>
                              <div className="mb-1.5 flex items-center justify-between text-[13px]">
                                <span className="font-medium">
                                  {rubric.category(cat.key, cat.label)}
                                </span>
                                <span className="text-muted-foreground tabular-nums">
                                  {p === null ? t('na') : `${p}/100`}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn('h-full rounded-full', barClass(score))}
                                  style={{ width: `${p ?? 0}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </CardContent>
                    </Card>
                  </div>
                )}

                {/* Site trust (Content Editor Quality, CE-043): with Quality's first phase */}
                {qualityPhase() >= 1 && (
                  <SiteTrustCard key={`site-trust-${activeBrandId}`} brandId={activeBrandId} />
                )}

                {firstRun && (
                  <Card>
                    <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
                      <Sparkles className="h-7 w-7 text-primary" />
                      <div className="text-base font-semibold">{t('emptyTitle')}</div>
                      <p className="max-w-md text-sm text-muted-foreground">{t('emptyBody')}</p>
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </TabsContent>

          <TabsContent value="pages">
            {errorCard ||
              (loading ? (
                listSkeleton
              ) : pages.length === 0 ? (
                <Card>
                  <CardContent className="py-8 text-center text-sm text-muted-foreground">
                    {t('lists.noPages')}
                  </CardContent>
                </Card>
              ) : pageView === 'board' && activeBrandId ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {t('pages.count', { count: pagesTotal })}
                    </span>
                    <div className="ms-auto flex items-center gap-2">
                      {pageViewToggle}
                      <ExportMenu busy={exporting} onExport={exportAll} />
                    </div>
                  </div>
                  <AuditPageBoard
                    key={`${activeBrandId}|${listSince ?? ''}`}
                    brandId={activeBrandId}
                    since={listSince}
                    version={pagesRead}
                    primaryHost={primaryHost}
                    onStatusChange={canManage ? handleWorkStatus : undefined}
                  />
                </div>
              ) : (
                <AuditPagesTable
                  showTitle={false}
                  pages={pagesShown}
                  total={pagesTotal}
                  primaryHost={primaryHost}
                  loading={loadingMore}
                  pager={
                    <TablePager
                      page={listPageShown}
                      totalPages={listPages}
                      total={pagesTotal}
                      start={listStart}
                      end={listEnd}
                      onPage={showListPage}
                      pageSize={pageSize}
                      onPageSize={changePageSize}
                    />
                  }
                  onDeleteRun={canManage ? handleDelete : undefined}
                  onWorkStatus={canManage ? handleWorkStatus : undefined}
                  selected={selected}
                  onSelect={handleSelect}
                  templates={groupByTemplate ? templates : null}
                  headerAction={
                    <div className="flex items-center gap-2">
                      {pageViewToggle}
                      <Button
                        variant={groupByTemplate ? 'secondary' : 'ghost'}
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        aria-pressed={groupByTemplate}
                        onClick={() => setGroupByTemplate((on) => !on)}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        {t('pages.groupByTemplate')}
                      </Button>
                      <ExportMenu busy={exporting} onExport={exportAll} />
                    </div>
                  }
                  toolbar={
                    selectedPages.length > 0 && (
                      <AuditBulkBar
                        count={selectedPages.length}
                        quota={quota}
                        starting={startingBulk}
                        onAudit={guard(confirmReaudit, { action: tActions('auditPages') })}
                        onExport={(format) => exportPages(selectedPages, format)}
                        onClear={() => setSelected(new Set())}
                      />
                    )
                  }
                />
              ))}
          </TabsContent>

          {issuesShown && (
            <TabsContent value="issues">
              {errorCard ||
                (!opps ? (
                  listSkeleton
                ) : (
                  <OpportunitiesTable
                    opportunities={shownOpps}
                    excluded={opps.excluded}
                    staleDays={opps.staleDays}
                    filters={
                      <OpportunityFilterChips
                        opportunities={opps.opportunities}
                        filter={filterShown}
                        onFilter={setOppFilter}
                        staleDays={opps.staleDays}
                        action={
                          filterShown === 'notAudited' && (
                            <Button
                              size="sm"
                              className="ms-2 h-7 rounded-full px-3 text-xs"
                              disabled={startingBulk}
                              onClick={guard(() => confirmOpps(shownOpps, 'notAudited'), {
                                action: tActions('auditPages'),
                              })}
                            >
                              {t('opportunities.auditAll', {
                                count: shownOpps.filter((o) => !o.running).length,
                              })}
                            </Button>
                          )
                        }
                      />
                    }
                    selected={oppSelected}
                    onSelect={handleOppSelect}
                    // Pins and exclusions hold for the whole brand: admins and
                    // managers change them, as the server allows.
                    onRestore={
                      canManage
                        ? guard((urls: string[]) => void handleRestore(urls), {
                            action: tActions('restorePages'),
                          })
                        : undefined
                    }
                    toolbar={
                      selectedOpps.length > 0 && (
                        <AuditBulkBar
                          count={selectedOpps.length}
                          audits={oppAuditUrls.length}
                          quota={quota}
                          starting={startingBulk}
                          auditLabel={t('opportunities.auditSelected')}
                          onAudit={guard(() => confirmOpps(selectedOpps, 'picked'), {
                            action: tActions('auditPages'),
                          })}
                          onClear={() => setOppSelected(new Set())}
                        >
                          {canManage && (
                            <>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1.5 text-xs"
                                disabled={selectedOppUrls.length === 0}
                                onClick={guard(() => void handlePin(), {
                                  action: tActions(allPinned ? 'unpinPages' : 'pinPages'),
                                })}
                              >
                                <Pin className="h-3 w-3" />
                                {allPinned ? t('opportunities.unpin') : t('opportunities.pin')}
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1.5 text-xs"
                                onClick={guard(() => void handleExclude(), {
                                  action: tActions('excludePages'),
                                })}
                              >
                                <EyeOff className="h-3 w-3" />
                                {t('opportunities.exclude')}
                              </Button>
                            </>
                          )}
                          {!canManage && (
                            <span className="text-xs text-muted-foreground">
                              {t('opportunities.prefsManagersOnly')}
                            </span>
                          )}
                        </AuditBulkBar>
                      )
                    }
                  />
                ))}
            </TabsContent>
          )}
        </Tabs>
      </div>
    </CardImageScope>
  );
}
