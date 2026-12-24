'use client';

import { useBrandStore } from '@/stores/use-brand-store';

/**
 * Whether the active brand's sentiment shows: not when Ansvisor staff turned
 * its sentiment analysis off (brands.sentiment_enabled, 00622), when every
 * answer is saved neutral and a sentiment figure would say nothing.
 */
export function useSentimentShown(): boolean {
  return useBrandStore(
    (s) => s.brands.find((b) => b.id === s.activeBrandId)?.sentimentEnabled !== false,
  );
}
