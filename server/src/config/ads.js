import { COMMERCIAL } from '../lib/priority-core.js';

/**
 * Ads' earn-or-pay thresholds (ADS-01 §2): the defaults product sets. A
 * workspace can change them (spec §2: "workspace settings with defaults set
 * by product"); adsThresholds() lays its own over these.
 *
 * - minIntentWeight: a prompt has buying intent when its intent weighs this
 *   much or more (INTENT_WEIGHTS, priority-core.js). The default is the
 *   Action Center's own line for commercial, so comparison, best-top,
 *   vs-review and recommendation count (lib/ads/intent.js).
 * - leadPosition: we lead a prompt when AI names us at or above this
 *   position (1 = named first), even where another brand is named first more
 *   often. The standing that names the leader reads it too.
 * - minPaidVolume: Google searches a month (prompt_volumes.total_google_volume)
 *   from which paying is suggested: "the prompt has volume" when a rival
 *   leads, and "paid only above a volume threshold" when no one does. Below
 *   it, or without a measured volume, the rule says earn.
 */
export const ADS_THRESHOLDS = Object.freeze({
  minIntentWeight: COMMERCIAL,
  leadPosition: 1,
  minPaidVolume: 1000,
});

/** What each threshold may be; anything else is left at its default. */
const VALID = {
  minIntentWeight: (n) => n >= 0 && n <= 1,
  leadPosition: (n) => n >= 1,
  minPaidVolume: (n) => n >= 0,
};

/**
 * The defaults with a workspace's own thresholds laid over them. Unknown
 * keys, and values that aren't finite numbers in range, are ignored, so a
 * bad setting can't turn the rule off.
 *
 * @param {Partial<typeof ADS_THRESHOLDS> | null | undefined} [overrides]
 * @returns {Readonly<typeof ADS_THRESHOLDS>}
 */
export function adsThresholds(overrides) {
  if (!overrides || typeof overrides !== 'object') return ADS_THRESHOLDS;
  const merged = { ...ADS_THRESHOLDS };
  for (const key of Object.keys(ADS_THRESHOLDS)) {
    const value = overrides[key];
    if (typeof value === 'number' && Number.isFinite(value) && VALID[key](value)) {
      merged[key] = value;
    }
  }
  return Object.freeze(merged);
}

/**
 * The ad platforms Ads offers today (owner decision, 2026-12-05): Ads
 * launches with ChatGPT Ads only. Google Ads, Microsoft Advertising, Meta and
 * LinkedIn show as "Coming later", and nothing that depends on them is
 * offered. Google Ads' code stays in place, switched off by this list: add
 * 'google' to turn it on again (the web's lib/ads/channels.ts has the same
 * list: change both together). While Google isn't here:
 *
 *   - its connect and customers routes, and the google-ads integration
 *     provider, are not found; the daily sync skips its accounts;
 *   - its spend isn't read: paid per prompt stays "not measured", the
 *     Overview's and Campaigns' spend is ChatGPT Ads' only, and the paid
 *     watch (Action Center source google_ads, signal paid_overlap) doesn't run;
 *   - ad drafts are written and accepted for the live channels only, and the
 *     Google Ads Editor exports are not found;
 *   - a prompt's ad channels are the live ones only.
 */
export const ADS_LIVE_CHANNELS = Object.freeze(['chatgpt']);

/**
 * Whether Ads offers an ad platform now ('chatgpt', 'google', 'microsoft'…).
 * @param {string} channel
 * @param {readonly string[]} [live] the live channels (tests); ADS_LIVE_CHANNELS by default
 */
export function adsChannelLive(channel, live = ADS_LIVE_CHANNELS) {
  return live.includes(channel);
}

/** Whether Google Ads is offered now (see ADS_LIVE_CHANNELS). */
export function googleAdsLive(live = ADS_LIVE_CHANNELS) {
  return adsChannelLive('google', live);
}
