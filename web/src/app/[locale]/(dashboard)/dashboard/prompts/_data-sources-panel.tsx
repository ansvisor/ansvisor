'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button-variants';
import { Skeleton } from '@/components/ui/skeleton';
import { isCloud } from '@/config/plans';
import {
  BarChart3,
  Check,
  Clock,
  ExternalLink,
  Lock,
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
  key: string;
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
  // Read during the initial render rather than from an effect: setting it in
  // an effect dismisses on a second pass, so a previously hidden panel flashes
  // into view before disappearing again. Brought back from the "…" menu.
  const dismissed = useDataSourcesDismissed();

  const sources = useMemo<Source[] | null>(() => {
    // Ansvisor Cloud has every source's credentials, so the panel is known to
    // show all three before the read: it is in place from the first frame,
    // each status waiting in its own line, and the suggestions below it never
    // move when the read lands (it is queued behind theirs). Self-hosted, which
    // sources show depends on the read, so the panel waits for it.
    const cloud = isCloud();
    if (states === undefined && !cloud) return null;
    // Best effort: a status failure must never delay or break the
    // suggestions themselves. Self-hosted the panel simply stays hidden; in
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
      {
        key: 'dataforseo',
        name: 'DataForSEO',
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
      // The product catalog, for a brand that sells online only (owner,
      // 1 Dec 2026): a brand that doesn't never sees a store's source here.
      ...(states?.catalog?.sellsOnline
        ? [
            {
              key: 'catalog',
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
  if (visible.length === 0) return null;

  // The panel stays put once everything is connected. It is the standing
  // answer to "what is behind these suggestions", not a prompt to act, and a
  // reader who connected a source last month should still be able to see that
  // it is the one doing the work. Dismissing it is the way to hide it.

  return (
    // Owner (30 Nov 2026): tighter and tidier. The pitch is at most two lines
    // and the privacy line one, in every language; the close button has its
    // own gutter instead of sitting on the last card's corner. Its layout
    // follows its own width, not the window's (owner, 5 Dec 2026): with Chat's
    // panel open the page is narrower, and the window-wide columns squeezed
    // the cards to a word a line.
    <div className="@container relative rounded-lg border bg-muted/20 p-4 pe-12">
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('hide')}
        className="absolute end-2.5 top-2.5 flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="size-4" />
      </button>

      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,24rem)_1fr]">
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Sparkles className="size-4 text-primary" />
            </span>
            <p className="text-sm font-medium leading-snug">{t('title')}</p>
          </div>
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{t('body')}</p>
          <Link href={SETTINGS_HREF} className={`${buttonVariants({ size: 'sm' })} self-start`}>
            {t('connectAll')}
          </Link>
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="size-3 shrink-0" />
            <span className="truncate">{t('secure')}</span>
          </p>
        </div>

        {/* As many cards a row as fit at a readable width; the rest wrap. */}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
          {visible.map((source) => (
            <div key={source.key} className="flex flex-col gap-2 rounded-lg border bg-card p-3">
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
          ))}
        </div>
      </div>
    </div>
  );
}
