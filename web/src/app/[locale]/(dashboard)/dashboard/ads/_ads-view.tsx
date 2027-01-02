'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import {
  Cable,
  Compass,
  Download,
  LayoutDashboard,
  Megaphone,
  PieChart,
  type LucideIcon,
} from 'lucide-react';
import { CardImageScope } from '@/components/card-image';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import { UpgradeCard } from '@/components/billing/upgrade-card';
import { useChatPageContext } from '@/components/chat/panel/chat-panel-context';
import { EarlyBadge, EarlyBand } from '@/components/early-access/early-access';
import { useEarlyAccess } from '@/components/early-access/context';
import { DateRangeFilter } from '@/components/filters/date-range-filter';
import { usePlanContext } from '@/components/providers/plan-provider';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { PLANS, hasFeature } from '@/config/plans';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import {
  ADS_PERIODS,
  DEFAULT_ADS_PERIOD,
  adsTabOf,
  adsTabsShown,
  type AdsPeriod,
  type AdsTab,
} from '@/lib/ads/tabs';
import { GOOGLE_ADS_LIVE } from '@/lib/ads/channels';
import { rangeChipLabel } from '@/lib/chat/page-context';
import type { ChatPageView } from '@/lib/chat/page-view';
import { isDemoSelected } from '@/lib/demo/demo-brand';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { AdsCampaigns } from './_campaigns';
import { AdsConnections } from './_connections';
import { AdsOpportunities } from './_opportunities';
import { AdsOverview } from './_overview';

/** Each tab as Chat's side panel names it (page-view.ts): the hash's ids are short. */
const TAB_NAMES: Record<AdsTab, string> = {
  ov: 'overview',
  op: 'opportunities',
  sov: 'paid_sov',
  cmp: 'campaigns',
  con: 'connections',
};

const TAB_ICONS: Record<AdsTab, LucideIcon> = {
  ov: LayoutDashboard,
  op: Compass,
  sov: PieChart,
  cmp: Megaphone,
  con: Cable,
};

// The address's hash, as a store: the browser's hashchange (a link, Back),
// and a tab picked here, which writes the hash without one.
const hashListeners = new Set<() => void>();
function subscribeHash(listener: () => void) {
  hashListeners.add(listener);
  window.addEventListener('hashchange', listener);
  return () => {
    hashListeners.delete(listener);
    window.removeEventListener('hashchange', listener);
  };
}
const readHash = () => window.location.hash;
const noHash = () => '';

/** The open tab, kept in the address's hash (`#op`), and the way to open another. */
function useAdsTab(): [AdsTab, (tab: AdsTab) => void] {
  const tab = adsTabOf(useSyncExternalStore(subscribeHash, readHash, noHash));
  const open = useCallback((next: AdsTab) => {
    try {
      // Replaced, not pushed: Back leaves the page, as the mockup's tabs do.
      window.history.replaceState(window.history.state, '', `#${next}`);
    } catch {
      // The address only remembers the tab.
    }
    for (const listener of hashListeners) listener();
  }, []);
  return [tab, open];
}

/**
 * Whether the workspace reads Ads (ADS-01 §8, owner A2): Growth and above.
 * Starter and the free trial (an Enterprise deal's trial keeps its plan) see
 * the Overview, Opportunities' first rows from the server, and each other
 * tab locked, with what Growth adds (DECISIONS J). The demo brand shows it as
 * Growth has it, its decisions the rule's. Self-hosted has no plans.
 *
 * `thresholds`: whether the workspace's own plan changes the thresholds, as
 * the server allows (routes/ads.js, PATCH /settings): Growth and above, not
 * the trial. They are the workspace's, so the demo brand's Growth doesn't
 * count. Early access shows every tab, on any plan: its example is no brand's.
 */
function useAdsAccess(): {
  readable: boolean;
  writable: boolean;
  trial: boolean;
  thresholds: boolean;
} {
  const { canUse, isCloud } = useFeatureGate();
  const { subscriptionStatus, ownPlanId } = usePlanContext();
  const demo = useBrandStore(isDemoSelected);
  const trial = isCloud && subscriptionStatus === 'trialing' && ownPlanId !== 'enterprise';
  const ownPlan = PLANS[ownPlanId] ?? PLANS.starter;
  const early = useEarlyAccess() !== null;
  if (early) return { readable: true, writable: true, trial: false, thresholds: true };
  const readable = !isCloud || (canUse('ads_read') && (!trial || demo));
  return {
    readable,
    writable: readable && !demo,
    trial,
    thresholds: !isCloud || (hasFeature(ownPlan, 'ads_read') && !trial),
  };
}

/**
 * Ads (ADS-01 §3, mockup): the header every app page has, then the tab row
 * with the period and Export on its right, then the open tab. The Overview
 * and Opportunities read their data for the period, on every plan (§8:
 * Starter and the trial too, their lock from the server). Campaigns and
 * Connections show what comes before an ad account can be connected, Paid
 * SoV what it will show; the period waits for their data and Export for
 * any, and Starter and the trial see their lock.
 */
export function AdsView() {
  const t = useTranslations('ads');
  const tRange = useTranslations('chatPanel.range');
  const [tab, openTab] = useAdsTab();
  const [period, setPeriod] = useState<AdsPeriod>(DEFAULT_ADS_PERIOD);
  const { readable, writable, trial, thresholds } = useAdsAccess();
  const early = useEarlyAccess() !== null;
  const { requiredPlanFor } = useFeatureGate();
  const Icon = TAB_ICONS[tab];
  // Paid SoV only once Google Ads is live (lib/ads/tabs.ts).
  const tabs = adsTabsShown();
  const periodOff = tab !== 'ov' && tab !== 'op' && tab !== 'cmp';

  // What Chat's side panel sees of Opportunities' list, which keeps its own filter.
  const [listView, setListView] = useState<ChatPageView | null>(null);

  // Chat's side panel sees the page: Ads, its period and three questions; and what else it
  // shows (the owner's plan, item 8): the open tab, and on Opportunities the prompts on screen.
  // Not in early access: Chat would take the example for the brand's.
  useChatPageContext(
    early
      ? null
      : {
          pageName: t('title'),
          dateRange: { from: period, to: null, label: rangeChipLabel(period, {}, tRange) },
          suggestions: [t('chat.pay'), t('chat.rivals'), t('chat.earn')],
          view: { tab: TAB_NAMES[tab], ...(tab === 'op' && listView ? listView : {}) },
        },
  );

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            {t('title')}
            <EarlyBadge />
          </h1>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
      </HeaderWithAiUsage>
      <EarlyBand />

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b">
        <div
          role="tablist"
          aria-label={t('tabs.label')}
          className="flex gap-6 overflow-x-auto"
          data-slot="ads-tabs"
        >
          {tabs.map((id) => {
            // The tab row's look is Brand Visibility's (components/brand-visibility/tabs.tsx).
            const tabProps = {
              type: 'button' as const,
              role: 'tab',
              id: `ads-tab-${id}`,
              'aria-selected': id === tab,
              'aria-controls': `ads-panel-${id}`,
              'data-action': 'ads.tab',
              'data-tab': id,
              onClick: () => openTab(id),
              className: cn(
                '-mb-px shrink-0 border-b-2 pb-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                id === tab
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              ),
            };
            if (id !== 'sov') {
              return (
                <button key={id} {...tabProps}>
                  {t(`tabs.${id}`)}
                </button>
              );
            }
            // Paid SoV says what it stands for on hover and focus (§3.3), and
            // to a screen reader through its description.
            return (
              <Tooltip key={id}>
                <TooltipTrigger
                  render={<button {...tabProps} aria-describedby="ads-tab-sov-tip" />}
                >
                  <span className="underline decoration-muted-foreground/60 decoration-dotted underline-offset-4">
                    {t('tabs.sov')}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t('tabs.sovTip')}</TooltipContent>
              </Tooltip>
            );
          })}
        </div>
        {/* Paid SoV is shown once Google Ads is live (lib/ads/tabs.ts). */}
        {tabs.includes('sov') && (
          <span id="ads-tab-sov-tip" className="sr-only">
            {t('tabs.sovTip')}
          </span>
        )}

        {/* The period and Export, as AI Referral Traffic has them: the period
            for the tab's data, Export off until Ads has data to export.
            Opportunities has its own, by its filter (_export.tsx). */}
        <div
          className="flex items-center gap-2 pb-1.5"
          title={periodOff ? t('noDataYet') : undefined}
        >
          <DateRangeFilter
            value={period}
            onChange={setPeriod}
            presets={ADS_PERIODS}
            label={t('period')}
            labelHidden
            disabled={periodOff}
            action="ads.period"
          />
          {/* Its one export is for Google Ads Editor: only once Google Ads is live. */}
          {tab !== 'op' && GOOGLE_ADS_LIVE && (
            <span title={t('noDataYet')}>
              <Button variant="outline" className="gap-2" disabled data-action="ads.export">
                <Download className="h-4 w-4" />
                {t('export')}
              </Button>
            </span>
          )}
        </div>
      </div>

      <div
        role="tabpanel"
        id={`ads-panel-${tab}`}
        aria-labelledby={`ads-tab-${tab}`}
        data-slot="ads-panel"
        data-tab={tab}
      >
        <CardImageScope range={rangeChipLabel(period, {}, tRange)}>
          {tab === 'ov' ? (
            <AdsOverview period={period} onOpenTab={openTab} />
          ) : tab === 'op' ? (
            <AdsOpportunities
              period={period}
              writable={writable}
              thresholds={thresholds}
              onChatView={setListView}
            />
          ) : readable && tab === 'cmp' ? (
            <AdsCampaigns period={period} onOpenTab={openTab} />
          ) : readable && tab === 'con' ? (
            <AdsConnections />
          ) : readable ? (
            <div
              data-slot="ads-empty"
              className="rounded-xl border border-dashed py-12 text-center"
            >
              <Icon aria-hidden className="mx-auto h-10 w-10 text-muted-foreground/40" />
              <h2 className="mt-3 text-sm font-medium">{t('empty.title')}</h2>
              <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                {t('empty.sov')}
              </p>
            </div>
          ) : (
            <UpgradeCard
              feature="ads_read"
              source="ads"
              title={t(trial ? 'locked.titleTrial' : 'locked.title', {
                plan: requiredPlanFor('ads_read'),
              })}
              description={t('locked.description')}
            />
          )}
        </CardImageScope>
      </div>
    </div>
  );
}
