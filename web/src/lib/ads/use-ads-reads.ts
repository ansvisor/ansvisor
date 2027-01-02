'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { useEarlyAccess } from '@/components/early-access/context';
import * as api from './api';
import {
  sampleAccounts,
  sampleAnalytics,
  sampleCampaigns,
  sampleOpportunities,
  sampleOpportunity,
  sampleOverview,
  sampleSettings,
  type AdsSamplePrompt,
  type AdsSampleWords,
} from './sample';

const OWN = {
  readAdsOverview: api.readAdsOverview,
  readAdsOpportunities: api.readAdsOpportunities,
  readAdsOpportunity: api.readAdsOpportunity,
  readAdsCampaigns: api.readAdsCampaigns,
  readAdsAccounts: api.readAdsAccounts,
  readAdsAnalytics: api.readAdsAnalytics,
  readAdsSettings: api.readAdsSettings,
};
type AdsReads = typeof OWN;

/**
 * What the Ads tabs read: the brand's own from the API, or the example in early
 * access (./sample.ts), which asks the server for nothing. The same functions
 * on every render, as useKeptRead needs.
 */
export function useAdsReads(): AdsReads {
  const early = useEarlyAccess() !== null;
  // The prompts, topics and searches are Customer Simulation's example's.
  const t = useTranslations('simulation.sample');
  const tAds = useTranslations('ads.sample');
  return useMemo(() => {
    if (!early) return OWN;
    const words: AdsSampleWords = {
      topic: (key) => t(`topics.${key}`),
      prompt: (key) =>
        key === 'flat' || key === 'winter' || key === 'heavy'
          ? t(`waiting.${key}`)
          : t(`prompts.${key}`),
      search: (key) => t(`searches.${key}`),
      answer: (key, names) => tAds(`answers.${key}`, names),
      ad: (topic, part) => tAds(`ads.${topic}.${part}`),
    };
    return {
      readAdsOverview: async (_brand, period) => sampleOverview(period),
      readAdsOpportunities: async (_brand, period) =>
        sampleOpportunities(words, period, Date.now()),
      readAdsOpportunity: async (_brand, prompt) =>
        sampleOpportunity(prompt as AdsSamplePrompt, words, Date.now()),
      readAdsCampaigns: async (_brand, period) => sampleCampaigns(words, period, Date.now()),
      readAdsAccounts: async () => sampleAccounts(Date.now()),
      readAdsAnalytics: async () => sampleAnalytics(),
      readAdsSettings: async () => sampleSettings(),
    };
  }, [early, t, tAds]);
}
