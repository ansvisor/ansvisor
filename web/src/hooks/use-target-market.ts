import { useEffect, useState } from 'react';
import { readSiteLanguage } from '@/lib/ai-brand-setup';
import {
  DEFAULT_MARKET,
  hostOf,
  mainLanguageOf,
  marketFromDomain,
  marketFromLanguage,
  type SiteMarket,
} from '@/lib/market-from-domain';

/** How long the website stands still before its page is read: they are done typing. */
export const READ_SITE_MS = 800;

/**
 * The market a new brand targets: the country and language of the searches it
 * wants to be seen in, never the language of the person's own screens. Until
 * they pick, the website says it: by its country ending, else (.com) by the
 * language its home page is in. A picked country brings its main language,
 * and a picked language stays.
 *
 * `open`: the step is on screen and not being saved. The site is read only
 * then, so nothing changes under what was already saved.
 */
export function useTargetMarket(website: string, open = true) {
  const [pickedRegion, pickRegion] = useState<string | null>(null);
  const [pickedLanguage, pickLanguage] = useState<string | null>(null);
  const [read, setRead] = useState<{ host: string; market: SiteMarket | null } | null>(null);
  const host = hostOf(website);
  const byEnding = marketFromDomain(website);
  const asks =
    open &&
    !byEnding &&
    pickedRegion === null &&
    read?.host !== host &&
    /^[^\s.]+(\.[^\s.]+)*\.[a-z][a-z0-9-]+$/.test(host);
  useEffect(() => {
    if (!asks) return;
    let live = true;
    const timer = setTimeout(() => {
      readSiteLanguage(host)
        .catch(() => null)
        .then((tag) => {
          if (live) setRead({ host, market: marketFromLanguage(tag) });
        });
    }, READ_SITE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asks, host]);
  const market = byEnding ?? (read?.host === host ? read.market : null) ?? DEFAULT_MARKET;
  return {
    region: pickedRegion ?? market.region,
    language:
      pickedLanguage ?? (pickedRegion === null ? market.language : mainLanguageOf(pickedRegion)),
    pickRegion,
    pickLanguage,
  };
}
