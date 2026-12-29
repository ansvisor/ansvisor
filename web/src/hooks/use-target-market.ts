import { useState } from 'react';
import { DEFAULT_MARKET, mainLanguageOf, marketFromDomain } from '@/lib/market-from-domain';

/**
 * The market a new brand targets: the country and language of the searches it
 * wants to be seen in, never the language of the person's own screens. Until
 * they pick, the website's country ending says it; a picked country brings
 * its main language, and a picked language stays.
 */
export function useTargetMarket(website: string) {
  const [pickedRegion, pickRegion] = useState<string | null>(null);
  const [pickedLanguage, pickLanguage] = useState<string | null>(null);
  const market = marketFromDomain(website) ?? DEFAULT_MARKET;
  return {
    region: pickedRegion ?? market.region,
    language:
      pickedLanguage ?? (pickedRegion === null ? market.language : mainLanguageOf(pickedRegion)),
    pickRegion,
    pickLanguage,
  };
}
