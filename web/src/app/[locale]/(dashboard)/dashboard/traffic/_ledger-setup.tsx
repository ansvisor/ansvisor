'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { integrationPanelPath } from '@/lib/integration-links';
import {
  BarChart3,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crown,
  Eye,
  EyeOff,
  FileText,
  Handshake,
  Loader2,
  MoreHorizontal,
  ShoppingBag,
  X,
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { CHOOSE_PLAN_HREF } from '@/components/providers/upgrade-gate';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { InfoTip } from '@/components/settings/info-tip';
import { Card, CardContent } from '@/components/ui/card';
import { DotBadge, type DotTone } from '@/components/ui/dot-badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useIntegrationConnect } from '@/hooks/use-integration-connect';
import { useUserRole } from '@/hooks/use-user-role';
import type { SourceState } from '@/lib/actions/integrations';
import { conversionsSettingsPath } from '@/lib/brand-path';
import {
  LEDGER_WAYS,
  NO_CODE_WAYS,
  ledgerSetup,
  ledgerWayGroups,
  type LedgerSetupRead,
  type LedgerWay,
  type LedgerWayId,
  type LedgerWayState,
  type LedgerWayTarget,
} from '@/lib/ledger-setup';
import { getLedgerSetup } from '@/lib/traffic-reads';
import { HUBSPOT_SETTINGS_PATH, googleSourceStatus } from '@/lib/traffic-sources';
import { cn } from '@/lib/utils';

/**
 * AI Traffic › Revenue ledger with nothing in the range (conversion setup,
 * part 4; mockup conversion-setup-1213 §1): the ways of filling the ledger,
 * the two with no code first, each with a line, its state and one button to
 * where it is set up, then how many are set up. Since the owner's mockup
 * ledger-setup-card (22 Dec 2026): HubSpot, and a way the plan or server
 * doesn't bring, wait under a collapsed Other ways until set up; once a way
 * is set up the card opens as one line naming it, and × hides it for the
 * person on the brand until the tab's … menu shows it again
 * (lib/ledger-setup.ts ledgerWayGroups, _use-ledger-setup-hidden.ts). Admins and
 * managers get the buttons; anyone else a line saying who sets them up.
 * Each way's state is lib/ledger-setup.ts's, from the database's answer. A
 * way lays out by the list's own width (a container query), so its state
 * and button stay beside its line at 1024 px with the menu open, and go
 * under it where the list is narrow.
 */

const ICONS: Record<LedgerWayId, ReactNode> = {
  google_analytics: <BarChart3 className="h-3.5 w-3.5" />,
  thank_you_page: <CheckCheck className="h-3.5 w-3.5" />,
  forms: <FileText className="h-3.5 w-3.5" />,
  shopify: <ShoppingBag className="h-3.5 w-3.5" />,
  hubspot: <Handshake className="h-3.5 w-3.5" />,
};

const TONE: Record<LedgerWayState, DotTone> = {
  ready: 'green',
  waiting: 'amber',
  todo: 'muted',
  off: 'muted',
  locked: 'muted',
  unavailable: 'muted',
};

const smallButton = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-7 text-xs');

/** The badge's words: an integration that isn't connected says so. */
function badgeKey(way: LedgerWay): LedgerWayState | 'notConnected' {
  const integration = way.id === 'google_analytics' || way.id === 'hubspot';
  return integration && way.state === 'todo' && way.line === 'todo' ? 'notConnected' : way.state;
}

export function LedgerSetupCard({
  brandId,
  rangeLabel,
  visits,
  ga,
  canConnect,
  onConnected,
  conversionsEnabled,
  hidden,
  onHide,
}: {
  brandId: string;
  /** The page's own words for the range, e.g. "last 7 days". */
  rangeLabel: string;
  /** AI visits in the page's range; null while unknown. */
  visits: number | null;
  /** Google Analytics' state for the brand; null while unknown. */
  ga: SourceState | null;
  canConnect: boolean;
  onConnected: () => void;
  conversionsEnabled: boolean;
  /** Whether the person hid the card on the brand (useLedgerSetupHidden); null while it reads. */
  hidden: boolean | null;
  /** The card's ×: the tab's … menu shows it again. */
  onHide: () => void;
}) {
  const t = useTranslations('traffic.ledger.empty');
  const { canUse, requiredPlanFor } = useFeatureGate();
  const { canManage, canAdmin } = useUserRole();
  // The brand's read once it answers: null while it reads, its read null when it failed.
  const [loaded, setLoaded] = useState<{ brandId: string; read: LedgerSetupRead | null } | null>(
    null,
  );
  // The brand whose card was opened from its one line; Other ways opened, by brand.
  const [opened, setOpened] = useState<string | null>(null);
  const [otherOpened, setOtherOpened] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    getLedgerSetup(brandId)
      .then((read) => {
        if (!cancelled) setLoaded({ brandId, read });
      })
      .catch((err) => {
        // The list still shows each way, without its state.
        console.error('Failed to load the revenue ledger set-up list:', err);
        if (!cancelled) setLoaded({ brandId, read: null });
      });
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  if (hidden) return null;
  if (loaded?.brandId !== brandId || hidden === null) return <Skeleton className="h-48 w-full" />;

  const { read } = loaded;
  const setup = ledgerSetup({
    read,
    conversionsEnabled,
    ga: ga ? googleSourceStatus(ga) : null,
    dealsAllowed: canUse('crm_integrations'),
    canManage,
    canAdmin,
  });
  const groups = ledgerWayGroups(setup);
  const anyReady = read?.facts?.ready === true;
  const plan = requiredPlanFor('crm_integrations');
  const href: Record<Exclude<LedgerWayTarget, 'connectGa'>, string> = {
    conversions: conversionsSettingsPath(brandId),
    integrations: integrationPanelPath('google-analytics'),
    hubspot: HUBSPOT_SETTINGS_PATH,
    plans: CHOOSE_PLAN_HREF,
  };
  const names = (ways: LedgerWay[]) => ways.map((way) => t(`ways.${way.id}.name`)).join(' · ');
  const otherOpen = otherOpened === brandId;

  const action = (way: LedgerWay): ReactNode => {
    if (!way.action) return null;
    const label = t(`ways.${way.id}.${way.action.label}`);
    if (way.action.target === 'connectGa') {
      return canConnect ? <ConnectGaButton label={label} onConnected={onConnected} /> : null;
    }
    return (
      <Link href={href[way.action.target]} className={smallButton}>
        {way.action.target === 'plans' && <Crown className="h-3 w-3" />}
        {label}
      </Link>
    );
  };

  const row = (way: LedgerWay) => (
    <li
      key={way.id}
      data-way={way.id}
      data-state={setup.known ? way.state : undefined}
      className="flex flex-col gap-2 px-4 py-3 @lg:flex-row @lg:items-center @lg:gap-3"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span
          aria-hidden
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground"
        >
          {ICONS[way.id]}
        </span>
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            {t(`ways.${way.id}.name`)}
            {NO_CODE_WAYS.has(way.id) && (
              <span
                data-slot="no-code"
                className="rounded-full border border-emerald-600/30 px-1.5 text-[11px] leading-4 font-medium text-emerald-700 dark:border-emerald-400/30 dark:text-emerald-400"
              >
                {t('noCode')}
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground" data-slot="way-line">
            {t(`ways.${way.id}.${way.line}`, {
              count: read?.thankYouPages ?? 0,
              plan,
            })}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 ps-10 @lg:ps-0">
        {setup.known && (
          <DotBadge tone={TONE[way.state]} data-slot="way-state">
            {t(`status.${badgeKey(way)}`, { plan })}
          </DotBadge>
        )}
        {action(way)}
      </div>
    </li>
  );

  const hideButton = (
    <HeaderIconAction label={t('hide')}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('hide')}
        data-slot="ledger-setup-hide"
        onClick={onHide}
        className="text-muted-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </HeaderIconAction>
  );

  // Once a way is set up, the card opens as one line naming it.
  if (groups.setUp.length > 0 && opened !== brandId) {
    return (
      <Card data-slot="ledger-empty" data-state="slim" className="gap-0 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-green-500/15 text-green-700 dark:bg-green-400/15 dark:text-green-400"
          >
            <CheckCheck className="h-3 w-3" />
          </span>
          <button
            type="button"
            aria-expanded={false}
            data-slot="ledger-setup-open"
            onClick={() => setOpened(brandId)}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-sm text-start focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <span className="text-sm font-semibold">{t('slimTitle')}</span>
            <span className="min-w-0 text-sm" data-slot="ledger-setup-names">
              {names(groups.setUp)}
            </span>
            {groups.other.length > 0 && (
              <span className="text-xs text-muted-foreground">
                · {t('otherWays', { count: groups.other.length })}
              </span>
            )}
            <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
          <InfoTip
            label={t('whyEmpty')}
            text={[t('title', { range: rangeLabel }), t('readyBody')]}
          />
          {hideButton}
        </div>
      </Card>
    );
  }

  return (
    <Card data-slot="ledger-empty" data-state="open">
      <CardContent className="space-y-4">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-semibold" data-slot="ledger-empty-title">
              {anyReady ? t('title', { range: rangeLabel }) : t('setupTitleNoCode')}
            </p>
            <p className="max-w-3xl text-xs text-muted-foreground" data-slot="ledger-empty-body">
              {anyReady
                ? t('readyBody')
                : visits
                  ? t('visits', { count: visits, range: rangeLabel })
                  : t('noVisits')}
            </p>
          </div>
          {groups.setUp.length > 0 && (
            <HeaderIconAction label={t('collapse')}>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('collapse')}
                data-slot="ledger-setup-collapse"
                onClick={() => setOpened(null)}
                className="text-muted-foreground"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </Button>
            </HeaderIconAction>
          )}
          {hideButton}
        </div>

        {groups.main.length > 0 && (
          <ul className="@container divide-y rounded-lg border" data-slot="ledger-ways">
            {groups.main.map(row)}
          </ul>
        )}

        {groups.other.length > 0 && (
          <div className="rounded-lg border" data-slot="ledger-other-ways">
            <button
              type="button"
              aria-expanded={otherOpen}
              data-slot="ledger-other-toggle"
              onClick={() => setOtherOpened(otherOpen ? null : brandId)}
              className="flex w-full items-center gap-2 rounded-lg px-4 py-2.5 text-start text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {otherOpen ? (
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0" />
              ) : (
                <ChevronRight aria-hidden className="h-4 w-4 shrink-0 rtl:rotate-180" />
              )}
              <span className="shrink-0">{t('otherWays', { count: groups.other.length })}</span>
              {!otherOpen && (
                <span className="min-w-0 truncate text-xs font-normal">
                  · {names(groups.other)}
                </span>
              )}
            </button>
            {otherOpen && <ul className="@container divide-y border-t">{groups.other.map(row)}</ul>}
          </div>
        )}

        {setup.known ? (
          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
            data-slot="ledger-setup-progress"
          >
            {/* One way is enough, so once one is set up a bar at 1 of 5 would
                read as unfinished: it says how many are set up instead. */}
            {setup.ready === 0 && (
              <span
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={LEDGER_WAYS.length}
                aria-valuenow={0}
                aria-label={t('progress', { ready: 0, total: LEDGER_WAYS.length })}
                className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"
              />
            )}
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              {setup.ready === 0
                ? t('progress', { ready: 0, total: LEDGER_WAYS.length })
                : t('progressReady', { ready: setup.ready })}
              <InfoTip label={t('progressInfo')} text={t('progressNote')} />
            </span>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t('unknown')}</p>
        )}

        {!canManage && <p className="text-xs text-muted-foreground">{t('askManager')}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * The Revenue ledger tab's … menu, beside Export: it shows the ways to track
 * revenue again once × hid them, and hides them too. Always there on the
 * tab, so nothing moves when the person's choice is read.
 */
export function LedgerSetupMenu({
  hidden,
  onShow,
  onHide,
}: {
  hidden: boolean | null;
  onShow: () => void;
  onHide: () => void;
}) {
  const t = useTranslations('traffic.ledger.empty');
  return (
    <DropdownMenu>
      <HeaderIconAction label={t('menu')}>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('menu')}
              data-slot="ledger-setup-menu"
              className="text-muted-foreground"
              disabled={hidden === null}
            />
          }
        >
          <MoreHorizontal className="h-4 w-4" />
        </DropdownMenuTrigger>
      </HeaderIconAction>
      <DropdownMenuContent align="end" className="w-64">
        {hidden ? (
          <DropdownMenuItem onClick={onShow} data-slot="ledger-setup-show">
            <Eye className="me-2 h-4 w-4 shrink-0" />
            {t('menuShow')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onClick={onHide} data-slot="ledger-setup-hide-item">
            <EyeOff className="me-2 h-4 w-4 shrink-0" />
            {t('menuHide')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Connect Google Analytics in place, as the sections' own state does. */
function ConnectGaButton({ label, onConnected }: { label: string; onConnected: () => void }) {
  const t = useTranslations('traffic');
  const { connecting, connect } = useIntegrationConnect('google-analytics', {
    label: t('sources.ga'),
    callbackUrl: () => window.location.href,
    onStatus: (status) => {
      if (status === 'connected') onConnected();
    },
  });
  return (
    <Button
      variant="outline"
      size="sm"
      className="h-7 gap-1.5 text-xs"
      disabled={connecting}
      onClick={() => void connect()}
    >
      {connecting && <Loader2 className="h-3 w-3 animate-spin" />}
      {connecting ? t('sources.connecting') : label}
    </Button>
  );
}
