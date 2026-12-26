import { COUNTRY_CURRENCIES } from './country-currencies';

/**
 * The rules for the countries a product feed says its products are sold in
 * (#3856), as OpenAI's schema asks for them in `target_countries`: uppercase
 * two-letter codes (ISO 3166-1 alpha-2). Pure and with no import but the
 * country list, so Product Visibility's Readiness and the free feed checker
 * (#3857) judge a feed the same way.
 *
 * A country is never filled in from a currency, a language or a domain: one
 * the feed doesn't name is missing. A currency that isn't used in the
 * country is something to check, not an error: some shops price in another.
 */

/** Products named under each problem, as examples. */
export const COUNTRY_EXAMPLES = 3;

/** Codes people write that aren't a country's, when only one country can be meant. */
const MEANT: Readonly<Record<string, string>> = {
  UK: 'GB',
  EL: 'GR',
  USA: 'US',
  GBR: 'GB',
  CAN: 'CA',
  MEX: 'MX',
  AUS: 'AU',
  DEU: 'DE',
  FRA: 'FR',
  ITA: 'IT',
  ESP: 'ES',
  NLD: 'NL',
  TUR: 'TR',
  JPN: 'JP',
  BRA: 'BR',
  IND: 'IN',
};

/** The country's code, exactly as a feed must write it. */
export function isFeedCountry(code: string): boolean {
  return Object.hasOwn(COUNTRY_CURRENCIES, code);
}

/** The right code for one that isn't ("UK" → "GB", "us" → "US"); null when it can't be told. */
export function meantCountry(code: string): string | null {
  const upper = code.trim().toUpperCase();
  if (isFeedCountry(upper)) return upper;
  return Object.hasOwn(MEANT, upper) ? MEANT[upper] : null;
}

/** An item's countries and price, as its feed gives them. */
export interface CountryOffer {
  /** As written in the feed; empty when it names none. */
  countries: readonly string[];
  /** The price's currency; null when it has none, which isn't checked here. */
  currency: string | null;
}

export interface CountryCheck {
  /** It names no country. */
  missing: boolean;
  /** Codes that aren't a country's, each with the right one when it can be told. */
  invalid: { code: string; meant: string | null }[];
  /** Its countries where the price's currency isn't used. */
  mismatched: string[];
  /** Its countries written right. */
  valid: string[];
}

/** One item's countries checked. */
export function checkCountries({ countries, currency }: CountryOffer): CountryCheck {
  const codes = [...new Set(countries.map((code) => code.trim()).filter(Boolean))];
  const valid = codes.filter(isFeedCountry);
  return {
    missing: codes.length === 0,
    invalid: codes
      .filter((code) => !isFeedCountry(code))
      .map((code) => ({ code, meant: meantCountry(code) })),
    mismatched: currency
      ? valid.filter((code) => {
          const used = COUNTRY_CURRENCIES[code];
          return used.length > 0 && !used.includes(currency);
        })
      : [],
    valid,
  };
}

/** A product as the summary reads it. */
export interface CountryProduct {
  id: string;
  title: string;
  /** Its items' countries and prices: null when its source wasn't read for countries. */
  offers: readonly (CountryOffer & { price?: number | null })[] | null;
  /** Why it has none: its feed is still to be read for them, or its source never gives them. */
  unchecked?: 'unread' | 'source';
}

type Named = Pick<CountryProduct, 'id' | 'title'>;

export interface FeedCountries {
  /** Products whose feed was read for countries. */
  checked: number;
  /** Of them, those with nothing to fix or check. */
  ok: number;
  /** The countries written right, the most products first. */
  countries: { code: string; products: number }[];
  missing: { products: number; examples: Named[] };
  invalid: {
    products: number;
    /** Each wrong code, the most products first. */
    codes: { code: string; meant: string | null; products: number; example: Named }[];
  };
  mismatched: {
    products: number;
    examples: (Named & { countries: string[]; price: number | null; currency: string })[];
  };
  /** Products whose feed hasn't been read for countries yet. */
  unread: number;
  /** Products from a source that gives no countries: a store, or Merchant Center. */
  notGiven: number;
}

const byProducts = <T extends { code: string; products: number }>(a: T, b: T) =>
  b.products - a.products || (a.code < b.code ? -1 : 1);

/**
 * What a catalog's countries need, counted in products: a product has a
 * problem when any of its items does, and may be under more than one.
 */
export function feedCountries(products: readonly CountryProduct[]): FeedCountries {
  const missing: Named[] = [];
  const mismatched: FeedCountries['mismatched']['examples'] = [];
  const codes = new Map<string, FeedCountries['invalid']['codes'][number]>();
  const sold = new Map<string, number>();
  let checked = 0;
  let ok = 0;
  let invalid = 0;
  let unread = 0;
  let notGiven = 0;
  const byTitle = [...products].sort(
    (a, b) => a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1),
  );
  for (const { id, title, offers, unchecked } of byTitle) {
    if (!offers) {
      if (unchecked === 'source') notGiven += 1;
      else unread += 1;
      continue;
    }
    checked += 1;
    const named = { id, title };
    const checks = offers.map((offer) => ({ offer, check: checkCountries(offer) }));
    const lacks = checks.length === 0 || checks.some(({ check }) => check.missing);
    if (lacks) missing.push(named);
    const wrong = new Map(checks.flatMap(({ check }) => check.invalid.map((i) => [i.code, i])));
    if (wrong.size) invalid += 1;
    for (const { code, meant } of wrong.values()) {
      const kept = codes.get(code);
      if (kept) kept.products += 1;
      else codes.set(code, { code, meant, products: 1, example: named });
    }
    const other = checks.find(({ check }) => check.mismatched.length);
    if (other) {
      mismatched.push({
        ...named,
        countries: other.check.mismatched,
        price: other.offer.price ?? null,
        currency: other.offer.currency!,
      });
    }
    for (const code of new Set(checks.flatMap(({ check }) => check.valid))) {
      sold.set(code, (sold.get(code) ?? 0) + 1);
    }
    if (!lacks && !wrong.size && !other) ok += 1;
  }
  return {
    checked,
    ok,
    countries: [...sold].map(([code, count]) => ({ code, products: count })).sort(byProducts),
    missing: { products: missing.length, examples: missing.slice(0, COUNTRY_EXAMPLES) },
    invalid: { products: invalid, codes: [...codes.values()].sort(byProducts) },
    mismatched: { products: mismatched.length, examples: mismatched.slice(0, COUNTRY_EXAMPLES) },
    unread,
    notGiven,
  };
}
