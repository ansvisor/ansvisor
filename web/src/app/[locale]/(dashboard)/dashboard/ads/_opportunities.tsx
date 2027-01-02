'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { BrandAvatar } from '@/components/brand-avatar';
import { CardImage } from '@/components/card-image';
import { useEarlyAccess } from '@/components/early-access/context';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageLoading } from '@/components/ui/page-loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TABLE_SURFACE } from '@/components/ui/table-surface';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ValueBar } from '@/components/ui/value-bar';
import { useKeptRead } from '@/hooks/use-kept-read';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { Link } from '@/i18n/navigation';
import {
  setAdsDecision,
  type AdsChosenDecision,
  type AdsDecision,
  type AdsFilter as Filter,
  type AdsOpportunity,
} from '@/lib/ads/api';
import { GOOGLE_ADS_LIVE, adsChannelLive } from '@/lib/ads/channels';
import { ADS_SAMPLE_BRAND } from '@/lib/ads/sample';
import type { AdsPeriod } from '@/lib/ads/tabs';
import { useAdsReads } from '@/lib/ads/use-ads-reads';
import { viewRows, type ChatPageView } from '@/lib/chat/page-view';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import { useUpgradeWallShown } from '@/lib/friction-events';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { AdsExportMenu } from './_export';
import { AdsOpportunityDrawer } from './_opportunity-drawer';
import { AdsThresholds } from './_thresholds';

/** The filters (§3.2), in the mockup's order; overlap rows show under All. */
const FILTERS: Filter[] = ['all', 'earn_pay', 'pay', 'earn'];
const CHOICES: AdsChosenDecision[] = ['earn', 'pay', 'earn_pay'];

/** The mockup's pills: earn green, pay grey, earn + pay dark. */
const PILL: Record<AdsDecision, string> = {
  earn: 'border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-300',
  pay: 'bg-muted text-foreground',
  earn_pay: 'border-foreground bg-foreground text-background',
  overlap:
    'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300',
};

function Pill({ decision }: { decision: AdsDecision }) {
  const t = useTranslations('ads.opportunities.decisions');
  return (
    <span
      data-decision={decision}
      className={cn(
        'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        PILL[decision],
      )}
    >
      {t(decision)}
    </span>
  );
}

/** The decision in force; Admins and Managers change it here, others only read it. */
function Decision({
  row,
  onChange,
}: {
  row: AdsOpportunity;
  onChange: ((decision: AdsChosenDecision | null) => void) | null;
}) {
  const t = useTranslations('ads.opportunities');
  const label = (d: AdsDecision) => t(`decisions.${d}`);
  return (
    <div className="space-y-0.5">
      {onChange ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            data-action="ads.overrideDecision"
            className="inline-flex items-center gap-0.5 rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <Pill decision={row.decision} />
            <ChevronDown aria-hidden className="size-3.5 text-muted-foreground" />
            <span className="sr-only">{t('change')}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-60">
            <DropdownMenuRadioGroup
              value={row.decision}
              onValueChange={(d) => onChange(d as AdsChosenDecision)}
            >
              {CHOICES.map((d) => (
                <DropdownMenuRadioItem key={d} value={d} closeOnClick data-action="ads.setDecision">
                  {label(d)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            {row.override && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem data-action="ads.setDecision" onClick={() => onChange(null)}>
                  {t('useRecommended', { decision: label(row.recommended) })}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Pill decision={row.decision} />
      )}
      {row.override && (
        <small className="block text-xs text-muted-foreground">
          {t('recommended', { decision: label(row.recommended) })}
        </small>
      )}
    </div>
  );
}

/** The AI platform a channel's ads show on, for its logo. */
const CHANNEL_MARK = {
  chatgpt: 'chatgpt',
  google: 'google-aio',
  microsoft: 'copilot',
} as const;

/** Ads go only where the decision in force says to pay; earn and overlap need none. */
const PAYS = (d: AdsDecision) => d === 'pay' || d === 'earn_pay';

function Channels({ row }: { row: AdsOpportunity }) {
  const t = useTranslations('ads.opportunities');
  if (!PAYS(row.decision)) {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only">{t('noAdNeeded')}</span>
      </span>
    );
  }
  // The channels offered now (lib/ads/channels.ts), as the server gives them.
  const channels = row.adChannels.filter((c) => adsChannelLive(c));
  if (!channels.length) return t('noChannel');
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {channels.map((c) => (
        <span key={c} className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-background"
          >
            <AIProviderAvatar
              plain
              provider={resolveAIProvider(CHANNEL_MARK[c])}
              className="size-3.5"
            />
          </span>
          {t(`channels.${c}`)}
        </span>
      ))}
    </span>
  );
}

/**
 * Starter's and the trial's last row (mockup): one line, a data row's height,
 * with how many more prompts the plan unlocks and Upgrade at its end. It
 * counts as an upgrade wall, like `UpgradeCard`.
 */
function LockRow({ locked }: { locked: number }) {
  const t = useTranslations('ads.opportunities');
  const tCommon = useTranslations('common');
  const { requiredPlanFor } = useFeatureGate();
  useUpgradeWallShown({ reason: 'plan', feature: 'ads_read', source: 'ads' });
  return (
    <TableRow data-slot="ads-lock-row" data-card-image="skip" className="hover:bg-transparent">
      {/* py-3 and a small button: a two-line data row's height. */}
      <TableCell colSpan={6} className="py-3">
        <div className="flex items-center gap-2">
          <Lock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
            {t('lock', { count: locked, plan: requiredPlanFor('ads_read') })}
          </span>
          <Link
            href="/dashboard/settings?tab=billing"
            data-action="plan.upgrade"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
          >
            {tCommon('upgrade')}
          </Link>
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Ads' Opportunities (ADS-01 §3.2, §9.3, §9.7, mockup): each buying-intent
 * prompt with its decision, who AI picks, Google searches and its ad
 * channels, filtered by decision. The rows come from the server: Starter and
 * the trial get theirs and a lock row for the rest. Admins and Managers
 * change a decision where the plan reads every row (`writable`), and export
 * the filter's rows for Google Ads Editor, as the server allows; Admins set
 * the thresholds. Open (`ads.openOpportunity`) opens the prompt's
 * drawer; the last one opened stays while it slides away.
 */
export function AdsOpportunities({
  period,
  writable,
  thresholds,
  onChatView,
}: {
  period: AdsPeriod;
  writable: boolean;
  /** The workspace's own plan changes the thresholds: not Starter, not the trial, on any brand. */
  thresholds: boolean;
  /** What Chat's side panel sees of the list (the prompts on screen); null when gone. */
  onChatView?: (view: ChatPageView | null) => void;
}) {
  const t = useTranslations('ads.opportunities');
  const tTabs = useTranslations('ads.tabs');
  const { canManage, canAdmin } = useUserRole();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId));
  const early = useEarlyAccess();
  const { readAdsOpportunities } = useAdsReads();
  const {
    value: page,
    failed,
    reload,
    update,
  } = useKeptRead('ads-opportunities', readAdsOpportunities, brandId ? [brandId, period] : null);
  const [filter, setFilter] = useState<Filter>('all');
  const [opened, setOpened] = useState<{ id: string; open: boolean } | null>(null);
  const openedFrom = useRef<HTMLElement | null>(null);

  // What Chat's side panel sees of the list (the owner's plan, item 8): once read, the prompts
  // on screen under the filter, by their ids, with how many there are.
  const shown = page ? page.rows : null;
  const filtered = shown && (filter === 'all' ? shown : shown.filter((r) => r.decision === filter));
  const chatView = filtered
    ? JSON.stringify({
        rows: viewRows(filtered, (r) => ({ ref: r.promptId, label: r.text })),
        total: filtered.length,
      } satisfies ChatPageView)
    : null;
  useEffect(() => {
    onChatView?.(chatView ? (JSON.parse(chatView) as ChatPageView) : null);
  }, [onChatView, chatView]);
  useEffect(() => () => onChatView?.(null), [onChatView]);

  if (!page && !failed) return <PageLoading />;
  if (!page || !brandId) {
    return (
      <p role="alert" className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">
        {t('failed')}
      </p>
    );
  }

  const patch = (promptId: string, next: Partial<AdsOpportunity>) =>
    update((was) => ({
      ...was,
      rows: was.rows.map((x) => (x.promptId === promptId ? { ...x, ...next } : x)),
    }));
  // Shown at once, then as saved; put back when the server refuses it.
  const change = async (row: AdsOpportunity, decision: AdsChosenDecision | null) => {
    if (early) return early();
    const { override, recommended } = row;
    patch(row.promptId, {
      decision: decision ?? recommended,
      override: decision && {
        decision,
        setBy: override?.setBy ?? '',
        setAt: override?.setAt ?? '',
      },
    });
    try {
      const saved = await setAdsDecision(brandId, row.promptId, decision);
      patch(row.promptId, {
        decision: saved.override?.decision ?? recommended,
        override: saved.override,
      });
    } catch {
      patch(row.promptId, { decision: row.decision, override });
      toast.error(t('saveFailed'));
    }
  };

  const count = (f: Filter) =>
    f === 'all' ? page.rows.length : page.rows.filter((r) => r.decision === f).length;
  const rows = filter === 'all' ? page.rows : page.rows.filter((r) => r.decision === filter);
  const openedRow = page.rows.find((r) => r.promptId === opened?.id);
  const leader = (r: AdsOpportunity) =>
    r.leader === 'us'
      ? t('leaderUs')
      : r.leader === 'none'
        ? t('leaderNone')
        : (r.leaderName ?? t('leaderRival'));

  // Who leads, for its logo; no one, or a competitor since removed, has none.
  const ownBrand = early
    ? { name: ADS_SAMPLE_BRAND.name, primaryDomain: ADS_SAMPLE_BRAND.domain }
    : brand && { name: brand.name, logoUrl: brand.logoUrl, domains: brand.domains };
  const leaderMark = (r: AdsOpportunity) =>
    r.leader === 'us'
      ? ownBrand
      : r.leaderName
        ? { name: r.leaderName, primaryDomain: r.leaderDomain ?? undefined }
        : null;
  const mostSearched = Math.max(0, ...page.rows.map((r) => r.volume ?? 0));

  if (page.rows.length === 0 && page.locked === 0) {
    return (
      <div data-slot="ads-empty" className="rounded-xl border border-dashed py-12 text-center">
        <h2 className="text-sm font-medium">{t('emptyTitle')}</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{t('empty')}</p>
      </div>
    );
  }

  return (
    <div data-slot="ads-opportunities" data-card="box" className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label={t('filter')}
          className="flex h-8 w-fit overflow-hidden rounded-md border"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              data-action="ads.filterDecision"
              data-filter={f}
              onClick={() => setFilter(f)}
              className={cn(
                'px-3 text-xs font-medium transition-colors',
                filter === f
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-card text-foreground hover:bg-muted',
              )}
            >
              {t('filterCount', {
                label: f === 'all' ? t('all') : t(`decisions.${f}`),
                count: count(f),
              })}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        {/* Its one export is for Google Ads Editor: only once Google Ads is live. */}
        {canManage && writable && GOOGLE_ADS_LIVE && (
          <AdsExportMenu brandId={brandId} decision={filter} period={period} />
        )}
        {canAdmin && thresholds && <AdsThresholds onSaved={() => void reload()} />}
        {rows.length > 0 && <CardImage card="ads-opportunities" title={tTabs('op')} />}
      </div>
      {page.rows.some((r) => !r.paidMeasured) && (
        <p className="text-xs text-muted-foreground">{t('paidNotMeasured')}</p>
      )}

      <div className={cn('overflow-hidden rounded-xl border', TABLE_SURFACE)}>
        <Table className="[&_td]:px-3.5 [&_td]:py-2.5 [&_th]:px-3.5">
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.prompt')}</TableHead>
              <TableHead>{t('columns.decision')}</TableHead>
              <TableHead>{t('columns.leader')}</TableHead>
              <TableHead className="text-end">{t('columns.searches')}</TableHead>
              <TableHead>{t('columns.channels')}</TableHead>
              <TableHead data-card-image="skip">
                <span className="sr-only">{t('open')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.promptId}
                data-prompt-id={r.promptId}
                data-state={opened?.open && opened.id === r.promptId ? 'selected' : undefined}
              >
                <TableCell className="min-w-52 max-w-md whitespace-normal">
                  <span className="font-medium">{r.text}</span>
                  {r.topic?.name && (
                    <small className="block text-xs text-muted-foreground">
                      {t('topic', { name: r.topic.name })}
                    </small>
                  )}
                </TableCell>
                <TableCell>
                  <Decision
                    row={r}
                    onChange={canManage && writable ? (d) => void change(r, d) : null}
                  />
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2.5" data-slot="ads-leader">
                    {leaderMark(r) && (
                      <BrandAvatar
                        {...leaderMark(r)!}
                        className="size-7 shrink-0 rounded-md"
                        fallbackClassName="bg-secondary text-secondary-foreground"
                      />
                    )}
                    <div>
                      <span className="font-medium">{leader(r)}</span>
                      <small className="block text-xs text-muted-foreground">
                        {t('you', {
                          at: r.ourPosition ?? (r.weNamed ? 'named' : 'none'),
                          cited: String(r.weCited),
                        })}
                      </small>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="text-end tabular-nums" data-slot="ads-searches">
                  {r.volume === null ? (
                    <span className="text-muted-foreground">{t('notMeasured')}</span>
                  ) : (
                    <>
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <span
                              tabIndex={0}
                              className="font-medium underline decoration-muted-foreground/60 decoration-dotted underline-offset-4"
                            />
                          }
                        >
                          {formatCompactNumber(r.volume)}
                        </TooltipTrigger>
                        <TooltipContent>
                          {t('searchesTip', { google: formatNumber(r.volume) })}
                        </TooltipContent>
                      </Tooltip>
                      <ValueBar value={r.volume} max={mostSearched} className="ms-auto mt-1.5" />
                    </>
                  )}
                </TableCell>
                <TableCell data-slot="ads-channels">
                  <Channels row={r} />
                </TableCell>
                <TableCell data-card-image="skip" className="text-end">
                  <Button
                    size="sm"
                    variant="outline"
                    data-action="ads.openOpportunity"
                    onClick={(e) => {
                      openedFrom.current = e.currentTarget;
                      setOpened({ id: r.promptId, open: true });
                    }}
                  >
                    {t('open')}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-6 text-center text-muted-foreground">
                  {t('noneFiltered')}
                </TableCell>
              </TableRow>
            )}
            {page.locked > 0 && <LockRow locked={page.locked} />}
          </TableBody>
        </Table>
      </div>
      {openedRow && (
        <AdsOpportunityDrawer
          key={openedRow.promptId}
          row={openedRow}
          open={opened?.open ?? false}
          brandId={brandId}
          period={period}
          decision={<Decision row={openedRow} onChange={null} />}
          canSend={canManage && writable}
          finalFocus={openedFrom}
          onClose={() => setOpened({ id: openedRow.promptId, open: false })}
        />
      )}
    </div>
  );
}
