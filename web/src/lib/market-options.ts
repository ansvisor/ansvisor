import { ALL_COUNTRY_CODES, ALL_LANGUAGE_CODES } from '@/config/markets';
import { LANGUAGES, REGIONS } from '@/config/prompt-options';
import { locationSearchText, regionLabel } from '@/lib/region';

/** One row of a searchable picker: what it saves, shows, and is found by. */
export interface MarketOption {
  value: string;
  label: string;
  /** What the search box matches against: the label and its other names. */
  search: string;
}

const POPULAR_COUNTRIES = REGIONS.map((r) => r.code as string);
const POPULAR_LANGUAGES = LANGUAGES.map((l) => l.code as string);

/** The common ones in their own order, then the rest by label, A to Z. */
function popularFirst(options: MarketOption[], popular: string[], locale: string): MarketOption[] {
  return [...options].sort((a, b) => {
    const pa = popular.indexOf(a.value);
    const pb = popular.indexOf(b.value);
    if (pa !== -1 || pb !== -1) return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
    return a.label.localeCompare(b.label, locale);
  });
}

/**
 * Every country a brand's market can be, named in the reader's language and
 * found by its other names too ("Turkey" finds Türkiye). `current` stays in
 * the list when it isn't a known code, so a saved value still shows.
 */
export function countryOptions(locale: string, current?: string | null): MarketOption[] {
  const codes = [...ALL_COUNTRY_CODES];
  if (current && !codes.includes(current)) codes.unshift(current);
  return popularFirst(
    codes.map((code) => ({
      value: code,
      label: regionLabel(code, locale),
      search: locationSearchText(code, locale),
    })),
    POPULAR_COUNTRIES,
    locale,
  );
}

/** A language's name in the reader's language (en → "İngilizce"); its code without one. */
export function languageName(code: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale], { type: 'language' }).of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

/**
 * Every language prompts and suggestions can be written in, as "Polish (pl)"
 * in the reader's language, found by its English name and code too.
 */
export function languageOptions(locale: string, current?: string | null): MarketOption[] {
  const codes = [...ALL_LANGUAGE_CODES];
  if (current && !codes.includes(current)) codes.unshift(current);
  return popularFirst(
    codes.map((code) => {
      const name = languageName(code, locale);
      return {
        value: code,
        label: `${name} (${code})`,
        search: [name, languageName(code, 'en'), code].join(' '),
      };
    }),
    POPULAR_LANGUAGES,
    locale,
  );
}
