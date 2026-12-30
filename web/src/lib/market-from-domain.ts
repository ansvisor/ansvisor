import { ALL_COUNTRY_CODES, ALL_LANGUAGE_CODES } from '@/config/markets';
import type { LanguageCode, RegionCode } from '@/config/prompt-options';

/**
 * A brand's target market as its website's country ending says it, for the
 * setup's "Select your target market" step to start on: www.lacoste.com.tr
 * starts on Türkiye and Turkish instead of the United States and English.
 * Only the regions the step offers (REGIONS); a generic ending (.com, .io,
 * .net…) says nothing, and the step keeps its own start. The person can
 * still change both.
 */
export interface DomainMarket {
  region: RegionCode;
  language: LanguageCode;
}

/** The market the step starts on when the domain says nothing. */
export const DEFAULT_MARKET: DomainMarket = { region: 'US', language: 'en' };

/**
 * A country-code ending's region: the last label, so .com.tr and .tr are
 * both Türkiye, .co.uk and .uk the United Kingdom.
 */
const TLD_REGIONS: Readonly<Record<string, RegionCode>> = {
  us: 'US',
  uk: 'GB',
  gb: 'GB',
  de: 'DE',
  fr: 'FR',
  tr: 'TR',
  jp: 'JP',
  br: 'BR',
  in: 'IN',
  au: 'AU',
  ca: 'CA',
  nl: 'NL',
  it: 'IT',
  es: 'ES',
  kr: 'KR',
  se: 'SE',
  mx: 'MX',
  sg: 'SG',
  ae: 'AE',
};

/**
 * Each region's main language among those the step offers (LANGUAGES). India
 * and Singapore start on English, the language most of their sites are in.
 */
const REGION_LANGUAGES: Readonly<Record<RegionCode, LanguageCode>> = {
  US: 'en',
  GB: 'en',
  DE: 'de',
  FR: 'fr',
  TR: 'tr',
  JP: 'ja',
  BR: 'pt',
  IN: 'en',
  AU: 'en',
  CA: 'en',
  NL: 'nl',
  IT: 'it',
  ES: 'es',
  KR: 'ko',
  SE: 'sv',
  MX: 'es',
  SG: 'en',
  AE: 'ar',
};

/** The host of what was typed in the website field: no scheme, path, port or trailing dot. */
export function hostOf(website: string): string {
  return website
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

/** The region a website's country ending names, or null for a generic one. */
export function regionFromDomain(website: string): RegionCode | null {
  const host = hostOf(website);
  const dot = host.lastIndexOf('.');
  if (dot <= 0) return null;
  return TLD_REGIONS[host.slice(dot + 1)] ?? null;
}

/** The main language of a region the step offers. */
export function languageForRegion(region: RegionCode): LanguageCode {
  return REGION_LANGUAGES[region];
}

/** The main language of any country in the market list; English where it isn't known. */
export function mainLanguageOf(region: string): string {
  const own = (REGION_LANGUAGES as Readonly<Record<string, string>>)[region];
  if (own) return own;
  try {
    const { language } = new Intl.Locale(`und-${region}`).maximize();
    return ALL_LANGUAGE_CODES.includes(language) ? language : DEFAULT_MARKET.language;
  } catch {
    return DEFAULT_MARKET.language;
  }
}

/**
 * The market the step starts on for a website: its country ending's region
 * and that region's main language, or null when the ending is generic.
 */
export function marketFromDomain(website: string): DomainMarket | null {
  const region = regionFromDomain(website);
  return region ? { region, language: languageForRegion(region) } : null;
}

/** A market from any country the app tracks, as a site's own language names it. */
export interface SiteMarket {
  region: string;
  language: string;
}

/**
 * The market a site's declared language points at (tr, tr-TR, pt-BR), for an
 * address with no country ending. Null for plain or American English: that is
 * where the step starts, and what site builders write when nobody chose.
 */
export function marketFromLanguage(tag: string | null): SiteMarket | null {
  if (!tag) return null;
  try {
    const own = new Intl.Locale(tag);
    const { language: base, region = '' } = own.maximize();
    const language = base === 'nb' || base === 'nn' ? 'no' : base;
    if (language === 'en' && region === 'US') return null;
    if (!ALL_LANGUAGE_CODES.includes(language) || !ALL_COUNTRY_CODES.includes(region)) return null;
    return { region, language };
  } catch {
    return null;
  }
}
