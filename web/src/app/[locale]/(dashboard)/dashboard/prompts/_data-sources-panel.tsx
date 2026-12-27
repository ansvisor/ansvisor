'use client';

import { useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { buttonVariants } from '@/components/ui/button-variants';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { isCloud } from '@/config/plans';
import { LABEL_ICON } from '@/lib/label-tones';
import {
  BarChart3,
  Check,
  Clock,
  ExternalLink,
  Info,
  Lock,
  MessagesSquare,
  Radar,
  Search,
  ShoppingBag,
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
 * A small "From N sources" on the Prompt Suggestions card (owner, 27 Dec
 * 2026; a strip above the list before that): the sources' cards open from it,
 * those always on first, then those to connect, and Connect stands beside it
 * while Search Console or GA4 is missing.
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

export function DataSources({
  states,
}: {
  /** undefined while loading, null when the read failed. */
  states: SuggestionSourceStates | null | undefined;
}) {
  const t = useTranslations('prompts.dataSources');
  const format = useFormatter();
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

  if (sources === null) return null;

  // A source the deployment has no credentials for is dropped rather than
  // shown as unavailable: on a self-host without them there is no flow to
  // complete, and offering one would be a dead end.
  const visible = sources.filter((s) => s.state !== 'not_configured');
  // Nothing beyond the brand's own answers: nothing to say or connect.
  if (visible.every((s) => s.key === 'answers')) return null;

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

  const count = visible.filter((s) => s.state === 'feeding').length;

  return (
    <div data-data-sources className="flex shrink-0 items-center gap-2">
      <Popover>
        <PopoverTrigger
          disabled={loading}
          className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          data-sources-trigger
        >
          {loading ? <Skeleton className="h-3.5 w-24" /> : t('count', { count })}
          <Info className="size-3.5" aria-hidden />
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-[min(34rem,calc(100vw-2rem))] space-y-3"
          data-sources-details
        >
          <p className="text-sm leading-snug" data-sources-line>
            {t('line.from', { sources: format.list(feeding) })}
            {missing && (
              <span className="text-muted-foreground"> {t('line.invite', { missing })}</span>
            )}
          </p>
          {[
            { title: t('line.alwaysOn'), group: always },
            { title: t('line.byConnecting'), group: connectable },
          ]
            .filter(({ group }) => group.length > 0)
            .map(({ title, group }) => (
              <div key={title} data-source-group className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">{title}</p>
                {/* As many cards a row as fit at a readable width; the rest wrap. */}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
                  {group.map((source) => (
                    <SourceCard key={source.key} source={source} />
                  ))}
                </div>
              </div>
            ))}
          <p className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="size-3 shrink-0" />
            <span className="truncate">{t('secure')}</span>
          </p>
        </PopoverContent>
      </Popover>
      {missing && (
        <Link
          href={SETTINGS_HREF}
          className={buttonVariants({ variant: 'outline', size: 'sm' })}
          title={t('line.invite', { missing })}
        >
          {t('connect')}
        </Link>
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
