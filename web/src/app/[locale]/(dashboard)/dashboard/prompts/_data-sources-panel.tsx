'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Skeleton } from '@/components/ui/skeleton';
import { isCloud } from '@/config/plans';
import { LABEL_ICON } from '@/lib/label-tones';
import { cn } from '@/lib/utils';
import {
  BarChart3,
  Check,
  ChevronDown,
  Clock,
  ExternalLink,
  Lock,
  MessagesSquare,
  Radar,
  Search,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  SourceState as SourceStatus,
  SuggestionSourceStates,
} from '@/lib/actions/integrations';

/**
 * What feeds this brand's suggestions, and what could (#659).
 *
 * Suggestions are measurably better when mined from the brand's own data —
 * real Search Console demand and real Analytics behaviour instead of modelled
 * guesses — but the connect flow lives in Settings, where nobody stumbles onto
 * it from here. This is the same flow, surfaced where the benefit is visible.
 *
 * A source only counts as connected when the org is linked AND this brand is
 * mapped to a property. Connected-but-unmapped silently produces nothing, so
 * it gets its own wording rather than a tick — and so does mapped-but-not-yet-
 * synced, which produces nothing until its first sync lands.
 *
 * One line since the topic suggestions mockup (the owner, 2026-12-11): the
 * suggestions already work, from the sources that are on, and connecting
 * Search Console or GA4 adds to them; the sources' cards wait behind
 * Details, those always on first, then those to connect.
 */

type SourceState =
  | 'not_configured'
  | 'not_connected'
  | 'connected_unmapped'
  | 'awaiting_data'
  | 'feeding'
  /** Not read yet: the card is in place, its status line waits. */
  | 'loading'
  /** The read failed: the card stays, with no status to show. */
  | 'unknown';

interface Source {
  key: 'answers' | 'dataforseo' | 'gsc' | 'ga' | 'catalog';
  name: string;
  /** What it adds, under prompts.dataSources.blurbs. */
  blurb: string;
  /** Official mark under web/public. Falls back to `icon` when absent. */
  logo: string | null;
  icon: typeof Search;
  iconClass: string;
  state: SourceState;
  /**
   * False for sources the customer does not connect themselves. DataForSEO is
   * our own key — it powers keyword and competition data for everyone on the
   * plan, so it has a state to report but nothing to click.
   */
  connectable: boolean;
  /** Where its Connect goes: Settings › Integrations, or a source's own panel there. */
  href?: string;
  /** Its Connect button's label, under prompts.dataSources; "connect" by default. */
  connectLabel?: 'connect' | 'addFeed';
}

/** Whether a source to connect still waits for its owner: not linked, or no property mapped. */
const toConnect = (source: Source | undefined) =>
  source?.state === 'not_connected' || source?.state === 'connected_unmapped';

const SETTINGS_HREF = '/dashboard/settings?tab=integrations';
/** Settings › Integrations with the product catalog's panel open. */
const CATALOG_HREF = '/dashboard/settings/integrations?integration=product-catalog';

/** Remembered across visits: a dismissed panel should stay dismissed. */
const DISMISSED_KEY = 'aeo:suggestion-sources-dismissed';

/** Told when the panel is hidden or brought back, so the "…" menu follows. */
const SOURCES_EVENT = 'prompts:data-sources';

/** Hidden in this visit, for a browser that keeps nothing (private windows). */
let hiddenThisVisit = false;

/** Whether this person hid the panel on this device. */
export function dataSourcesDismissed(): boolean {
  if (typeof window === 'undefined') return false;
  if (hiddenThisVisit) return true;
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** The panel's ×: hidden, and remembered on this device. */
function hideDataSources(): void {
  hiddenThisVisit = true;
  try {
    localStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Remembered for this visit only.
  }
  window.dispatchEvent(new Event(SOURCES_EVENT));
}

/**
 * Brings a hidden panel back: "Connect data sources" in the Prompts "…" menu
 * (owner, 30 Nov 2026: once closed with ×, nothing brought it back). Any
 * source added later (a store, say) shows in the same panel.
 */
export function showDataSources(): void {
  hiddenThisVisit = false;
  try {
    localStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Shown for this visit only.
  }
  window.dispatchEvent(new Event(SOURCES_EVENT));
}

/** Whether the panel is hidden, kept in step as it is hidden or brought back. */
export function useDataSourcesDismissed(): boolean {
  const [dismissed, setDismissed] = useState(dataSourcesDismissed);
  useEffect(() => {
    const follow = () => setDismissed(dataSourcesDismissed());
    window.addEventListener(SOURCES_EVENT, follow);
    return () => window.removeEventListener(SOURCES_EVENT, follow);
  }, []);
  return dismissed;
}

/**
 * The provider's own mark, falling back to a generic icon.
 *
 * Rendered as an <img> against web/public rather than inlined, matching how
 * platform logos already work here — and the fallback means a deployment
 * missing the asset shows a sensible icon instead of a broken image.
 */
function SourceMark({ source }: { source: Source }) {
  const [failed, setFailed] = useState(false);
  const Icon = source.icon;

  if (failed || !source.logo) return <Icon className={`h-4 w-4 shrink-0 ${source.iconClass}`} />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={source.logo}
      alt=""
      aria-hidden="true"
      className="h-4 w-4 shrink-0 object-contain"
      onError={() => setFailed(true)}
    />
  );
}

export function DataSourcesPanel({
  states,
}: {
  /** undefined while loading, null when the read failed. */
  states: SuggestionSourceStates | null | undefined;
}) {
  const t = useTranslations('prompts.dataSources');
  const format = useFormatter();
  const detailsId = useId();
  const [open, setOpen] = useState(false);
  // Read during the initial render rather than from an effect: setting it in
  // an effect dismisses on a second pass, so a previously hidden panel flashes
  // into view before disappearing again. Brought back from the "…" menu.
  const dismissed = useDataSourcesDismissed();

  const sources = useMemo<Source[] | null>(() => {
    // Ansvisor Cloud has every source's credentials, so the line is known to
    // show before the read: it is in place from the first frame, its sources
    // waiting, and the suggestions below it never move when the read lands
    // (it is queued behind theirs). Self-hosted, which sources show depends on
    // the read, so the line waits for it.
    const cloud = isCloud();
    if (states === undefined && !cloud) return null;
    // Best effort: a status failure must never delay or break the
    // suggestions themselves. Self-hosted the line simply stays hidden; in
    // the cloud it stays where it already is, without the statuses.
    if (states === null && !cloud) return [];
    const stateOf = (s: SourceStatus | undefined): SourceState =>
      states === undefined
        ? 'loading'
        : !s
          ? 'unknown'
          : !s.configured
            ? 'not_configured'
            : !s.connected
              ? 'not_connected'
              : !s.mapped
                ? 'connected_unmapped'
                : s.firstDataAt
                  ? 'feeding'
                  : 'awaiting_data';
    return [
      // The brand's own AI answers and the competitors in them: every brand's,
      // nothing to connect.
      {
        key: 'answers',
        name: t('answersName'),
        blurb: 'answers',
        logo: null,
        icon: MessagesSquare,
        iconClass: LABEL_ICON.yours,
        state: 'feeding',
        connectable: false,
      },
      {
        key: 'dataforseo',
        name: t('searchDataName'),
        blurb: 'dataforseo',
        logo: '/dataforseo.svg',
        icon: Radar,
        iconClass: 'text-violet-500',
        state:
          states === undefined
            ? 'loading'
            : states === null
              ? 'unknown'
              : states.dataForSeo.configured
                ? 'feeding'
                : 'not_configured',
        connectable: false,
      },
      {
        key: 'gsc',
        name: 'Google Search Console',
        blurb: 'gsc',
        logo: '/google-search-console.svg',
        icon: Search,
        iconClass: 'text-blue-500',
        state: stateOf(states?.gsc),
        connectable: true,
      },
      {
        key: 'ga',
        name: 'Google Analytics (GA4)',
        blurb: 'ga',
        logo: '/google-analytics.svg',
        icon: BarChart3,
        iconClass: 'text-amber-500',
        state: stateOf(states?.ga),
        connectable: true,
      },
      // The product catalog, for a brand that sells online only (owner,
      // 1 Dec 2026): a brand that doesn't never sees a store's source here.
      ...(states?.catalog?.sellsOnline
        ? [
            {
              key: 'catalog' as const,
              name: t('catalogName'),
              blurb: 'catalog',
              logo: null,
              icon: ShoppingBag,
              iconClass: 'text-emerald-600 dark:text-emerald-400',
              state: states.catalog.synced
                ? ('feeding' as const)
                : states.catalog.connected
                  ? ('awaiting_data' as const)
                  : ('not_connected' as const),
              connectable: true,
              href: CATALOG_HREF,
              connectLabel: 'addFeed' as const,
            },
          ]
        : []),
    ];
  }, [states, t]);

  const dismiss = useCallback(() => hideDataSources(), []);

  if (dismissed || sources === null) return null;

  // A source the deployment has no credentials for is dropped rather than
  // shown as unavailable: on a self-host without them there is no flow to
  // complete, and offering one would be a dead end.
  const visible = sources.filter((s) => s.state !== 'not_configured');
  // Nothing beyond the brand's own answers: nothing to say or connect.
  if (visible.every((s) => s.key === 'answers')) return null;

  // The line stays put once everything is connected. It is the standing
  // answer to "what is behind these suggestions", not a prompt to act, and a
  // reader who connected a source last month should still be able to see that
  // it is the one doing the work. Dismissing it is the way to hide it.
  const loading = states === undefined;
  const byKey = (key: Source['key']) => visible.find((s) => s.key === key);
  // The sources feeding the suggestions now, in the owner's order: the
  // answers and competitors, our search data, the catalog, then Search
  // Console and GA4 once they are.
  const feeding = (['answers', 'dataforseo', 'catalog', 'gsc', 'ga'] as const)
    .filter((key) => byKey(key)?.state === 'feeding')
    .flatMap((key) =>
      key === 'answers' ? [t('line.answers'), t('line.competitors')] : [t(`line.${key}`)],
    );
  // Search Console and GA4 still to connect: the line asks for them, once.
  const missing =
    toConnect(byKey('gsc')) && toConnect(byKey('ga'))
      ? 'both'
      : toConnect(byKey('gsc'))
        ? 'gsc'
        : toConnect(byKey('ga'))
          ? 'ga'
          : null;
  const always = visible.filter((s) => !s.connectable);
  const connectable = visible.filter((s) => s.connectable);

  return (
    <div data-data-sources className="@container relative rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 ps-4 pe-12">
        <Sparkles className={cn('size-4 shrink-0', LABEL_ICON.yours)} aria-hidden />
        <p className="min-w-[16rem] flex-1 text-sm leading-snug" data-sources-line>
          <span className="font-medium">{t('line.ready')}</span>{' '}
          {loading ? (
            <Skeleton className="inline-block h-3.5 w-64 max-w-full align-middle" />
          ) : (
            <span className="text-muted-foreground">
              {t('line.from', { sources: format.list(feeding) })}
              {missing && ` ${t('line.invite', { missing })}`}
            </span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1 text-muted-foreground"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((was) => !was)}
          >
            {t('line.details')}
            <ChevronDown
              className={cn('size-3.5 transition-transform', open && 'rotate-180')}
              aria-hidden
            />
          </Button>
          {missing && (
            <Link href={SETTINGS_HREF} className={buttonVariants({ size: 'sm' })}>
              {t('connect')}
            </Link>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('hide')}
        className="absolute end-2.5 top-2.5 flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" />
      </button>

      {/* The sources' cards: those always on, then those to connect. */}
      {open && (
        <div id={detailsId} className="space-y-3 border-t px-4 py-3">
          {/* The groups side by side, so the cards sit in one row when they
              fit (owner, 2026-12-11); a group that doesn't fit goes under. */}
          <div className="flex flex-wrap gap-3">
            {[
              { title: t('line.alwaysOn'), group: always },
              { title: t('line.byConnecting'), group: connectable },
            ]
              .filter(({ group }) => group.length > 0)
              .map(({ title, group }) => (
                <div
                  key={title}
                  data-source-group
                  className="min-w-0 space-y-2"
                  // Each group grows by its cards, so every card is as wide.
                  style={{ flex: `${group.length} 1 ${group.length * 11}rem` }}
                >
                  <p className="text-xs font-medium text-muted-foreground">{title}</p>
                  {/* As many cards a row as fit at a readable width; the rest wrap. */}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
                    {group.map((source) => (
                      <SourceCard key={source.key} source={source} />
                    ))}
                  </div>
                </div>
              ))}
          </div>
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="size-3 shrink-0" />
            <span className="truncate">{t('secure')}</span>
          </p>
        </div>
      )}
    </div>
  );
}

/** One source: its mark and name, what it adds, and its status or its Connect. */
function SourceCard({ source }: { source: Source }) {
  const t = useTranslations('prompts.dataSources');
  return (
    <div data-source={source.key} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <div className="flex items-center gap-2">
        <SourceMark source={source} />
        <span className="text-sm font-medium">{source.name}</span>
      </div>
      <p className="flex-1 text-xs text-muted-foreground leading-relaxed">
        {t(`blurbs.${source.blurb}`)}
      </p>
      {/* As tall as Connect's button in every state, so a status
          landing, whichever it is, moves nothing. */}
      <div className="flex min-h-8 items-center" data-source-status={source.state}>
        {source.state === 'loading' ? (
          <Skeleton className="h-4 w-24" />
        ) : source.state === 'unknown' ? null : source.state === 'feeding' ? (
          <span className="flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-400">
            <Check className="h-3.5 w-3.5" />
            {source.connectable ? t('connected') : t('enabled')}
          </span>
        ) : source.state === 'awaiting_data' ? (
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            {t('syncing')}
          </span>
        ) : !source.connectable ? null : (
          <Link
            href={source.href ?? SETTINGS_HREF}
            className={`${buttonVariants({ variant: 'outline', size: 'sm' })} gap-1.5`}
          >
            {source.state === 'connected_unmapped'
              ? t('mapProperty')
              : t(source.connectLabel ?? 'connect')}
            <ExternalLink className="h-3 w-3" />
          </Link>
        )}
      </div>
    </div>
  );
}
