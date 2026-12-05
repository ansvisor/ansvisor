import { GOOGLE_ADS_LIVE } from './channels';

/**
 * Ads' tabs (ADS-01 §3, mockup): each kept in the address's hash, as the
 * mockup has them, so a link can open one: `#ov` Overview (the default),
 * `#op` Opportunities, `#sov` Paid SoV, `#cmp` Campaigns, `#con` Connections.
 */
export const ALL_ADS_TABS = ['ov', 'op', 'sov', 'cmp', 'con'] as const;
export type AdsTab = (typeof ALL_ADS_TABS)[number];

/**
 * The tabs shown: Paid SoV only once Google Ads is live (lib/ads/channels.ts;
 * ChatGPT Ads only at launch, owner 2026-12-05).
 */
export function adsTabsShown(paidSov: boolean = GOOGLE_ADS_LIVE): readonly AdsTab[] {
  return ALL_ADS_TABS.filter((id) => id !== 'sov' || paidSov);
}

/** The tabs shown now, as adsTabsShown() gives them. */
export const ADS_TABS: readonly AdsTab[] = adsTabsShown();

export const DEFAULT_ADS_TAB: AdsTab = 'ov';

/** The tab a hash names ("#op" or "op") among those shown; the Overview for any other. */
export function adsTabOf(
  hash: string | null | undefined,
  tabs: readonly AdsTab[] = adsTabsShown(),
): AdsTab {
  const id = (hash ?? '').replace(/^#/, '');
  return (tabs as readonly string[]).includes(id) ? (id as AdsTab) : DEFAULT_ADS_TAB;
}

/** The period switch beside the tabs (§3): 30 days until a person picks another. */
export const ADS_PERIODS = ['7d', '30d', '90d'] as const;
export type AdsPeriod = (typeof ADS_PERIODS)[number];
export const DEFAULT_ADS_PERIOD: AdsPeriod = '30d';
