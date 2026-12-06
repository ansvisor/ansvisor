/**
 * The ad platforms Ads offers today (owner decision, 2026-12-05): Ads
 * launches with ChatGPT Ads only. Google Ads, Microsoft Advertising, Meta and
 * LinkedIn show as "Coming later", and nothing that depends on them is
 * offered. Google Ads' code stays in place, switched off by this list: add
 * 'google' to turn it on again. The API server has the same list
 * (server/src/config/ads.js ADS_LIVE_CHANNELS): change both together.
 *
 * A plain module, read by the page, Chat's Ads tools and skills.
 */
export type AdsPlatformChannel = 'chatgpt' | 'google' | 'microsoft';

export const ADS_LIVE_CHANNELS: readonly AdsPlatformChannel[] = ['chatgpt'];

/** Whether Ads offers an ad platform now. */
export function adsChannelLive(
  channel: string,
  live: readonly string[] = ADS_LIVE_CHANNELS,
): channel is AdsPlatformChannel {
  return live.includes(channel);
}

/**
 * Google Ads is live: its Connections card, the spend read from its search
 * terms (Overview, the drawer, Chat's /paid-overlap), the Google Ads Editor
 * exports and its ad drafts. Paid SoV comes back with it.
 */
export const GOOGLE_ADS_LIVE: boolean = adsChannelLive('google');

/** The draft channels offered now, in the Pay card's order. */
export const OFFERED_AD_CHANNELS: readonly AdsPlatformChannel[] = (
  ['chatgpt', 'google', 'microsoft'] as const
).filter((channel) => adsChannelLive(channel));
