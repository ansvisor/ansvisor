import { COUNTRY_CURRENCIES } from '@/lib/shopping/country-currencies';
import { AVAILABILITY } from './schema';

/**
 * One field's value, judged as OpenAI's schema writes it. `meant` is the same
 * value written right, given only when there is one way to read it; nothing
 * is filled in that the feed doesn't say.
 */

const CURRENCIES = new Set(Object.values(COUNTRY_CURRENCIES).flat());
const SYMBOLS: Readonly<Record<string, string>> = {
  '€': 'EUR',
  '£': 'GBP',
  '₺': 'TRY',
  '₹': 'INR',
};

export interface PriceCheck {
  problem: 'noCurrency' | 'format' | null;
  meant: string | null;
  /** The currency it names, however it's written; null when it names none we know. */
  currency: string | null;
}

/** A price as the schema has it: "79.99 USD", above zero, no thousands separator. */
export function checkPrice(raw: string): PriceCheck {
  const text = raw.trim();
  const symbol = text.match(/^[€£₺₹]|[€£₺₹]$/u)?.[0];
  const code = text.match(/^[a-z]{3}(?=[\s\d])|(?<=[\s\d])[a-z]{3}$/i)?.[0];
  const named = code?.toUpperCase() ?? (symbol ? SYMBOLS[symbol] : undefined);
  const currency = named && CURRENCIES.has(named) ? named : null;
  const amount = text.replace(code ?? symbol ?? '', '').replace(/\s/g, '');
  let plain: string | null = null;
  if (/^\d+(\.\d+)?$/.test(amount)) plain = amount;
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(amount)) plain = amount.replaceAll(',', '');
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(amount))
    plain = amount.replaceAll('.', '').replace(',', '.');
  else if (/^\d+,\d{1,2}$/.test(amount)) plain = amount.replace(',', '.');
  const positive = plain !== null && Number(plain) > 0;
  if (positive && !code && !/[^\d.,\s]/.test(text))
    return { problem: 'noCurrency', meant: null, currency: null };
  if (positive && currency && /^\d+(\.\d+)?\s[A-Z]{3}$/.test(text))
    return { problem: null, meant: null, currency };
  return {
    problem: 'format',
    meant: positive && currency ? `${plain} ${currency}` : null,
    currency,
  };
}

/** Null when it's one of the schema's words; else the one it means, or null when it can't be told. */
export function checkAvailability(raw: string): { meant: string | null } | null {
  const text = raw.trim();
  const words: readonly string[] = AVAILABILITY;
  if (words.includes(text)) return null;
  const word = text.toLowerCase().replace(/[\s-]+/g, '_');
  const meant = word === 'preorder' ? 'pre_order' : word;
  return { meant: words.includes(meant) ? meant : null };
}

/** A whole address, starting with http:// or https://. */
export function isWebAddress(raw: string): boolean {
  const text = raw.trim();
  if (!/^https?:\/\//i.test(text) || /\s/.test(text)) return false;
  try {
    return Boolean(new URL(text).hostname);
  } catch {
    return false;
  }
}

/**
 * The countries a row names, as written: a JSON list (["US","CA"]), or one
 * with commas, semicolons or bars. The server reads a connected feed's the
 * same way (server/src/lib/feeds/item.js, parseCountries).
 */
export function countriesOf(value: string | readonly string[] | undefined): string[] {
  const out = new Set<string>();
  for (const part of typeof value === 'string' ? [value] : (value ?? [])) {
    const text = part.trim();
    let list: unknown = null;
    if (text.startsWith('[')) {
      try {
        list = JSON.parse(text);
      } catch {
        // Not JSON after all: read as a plain list, without its brackets.
      }
    }
    const codes = Array.isArray(list)
      ? list.filter((code): code is string => typeof code === 'string')
      : text.replace(/^\[|\]$/g, '').split(/[,;|]/);
    for (const code of codes) {
      const clean = code
        .trim()
        .replace(/^["']|["']$/g, '')
        .trim()
        .slice(0, 60);
      if (clean) out.add(clean);
    }
  }
  return [...out].slice(0, 300);
}
