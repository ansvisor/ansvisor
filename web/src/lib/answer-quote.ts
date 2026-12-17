/**
 * A short quote from an AI answer for the positions panel's platform cards:
 * the passage around the brand's first mention (the answer's opening when it
 * doesn't name the brand), with the brand's names and the competitors' marked.
 *
 * Pure on purpose: the server action reads the answer and the names, this cuts
 * the quote, so only the quote ever leaves the server, never the answer.
 * Names are found as tracking finds them (mention-match.ts).
 */
import { cleanBrandAliases, withoutBracketNote } from '@/lib/brand-aliases';
import { highlightSegments, mentionExcerpt, type TextSegment } from '@/lib/mention-match';

/** The quote's most characters, "…" included: two or three lines in a card. */
export const QUOTE_MAX_CHARS = 320;

/** The names a quote marks: the brand's and its competitors'. */
export interface QuoteNames {
  brand: string[];
  competitors: string[];
}

/**
 * The names an answer calls the brand by, as tracking matches it: its name,
 * its name without a note in brackets, its other names (00575) and its
 * domains. Each once, case aside.
 */
export function brandQuoteNames(brand: {
  name: string | null | undefined;
  aliases: readonly unknown[] | null | undefined;
  domains: readonly string[];
}): string[] {
  const name = (brand.name ?? '').trim();
  return uniqueNames([
    name,
    withoutBracketNote(name),
    ...cleanBrandAliases(brand.aliases),
    ...brand.domains,
  ]);
}

/**
 * The names an answer calls the competitors by, as tracking matches them:
 * each one's name and domain, and those of the competitors merged into it
 * (00543). Each once, case aside.
 */
export function competitorQuoteNames(
  competitors: readonly { name: string | null; domain: string | null }[],
): string[] {
  return uniqueNames(competitors.flatMap((c) => [c.name ?? '', c.domain ?? '']));
}

function uniqueNames(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/**
 * The quote, split around the names in it for marking: at most
 * QUOTE_MAX_CHARS of the answer as prose, cut on whole words with "…" where
 * it was cut. Null when the answer has no text (emptied after 13 months, 00641).
 */
export function answerQuote(
  response: string | null | undefined,
  names: QuoteNames,
): TextSegment[] | null {
  if (!response?.trim()) return null;
  let quote = mentionExcerpt(response, names.brand);
  if (quote.length > QUOTE_MAX_CHARS) {
    // A long name can push the passage over: trim its end on a whole word.
    const end = quote.lastIndexOf(' ', QUOTE_MAX_CHARS - 1);
    quote = `${quote.slice(0, end > 0 ? end : QUOTE_MAX_CHARS - 1).trimEnd()}…`;
  }
  if (!quote.replace(/…/g, '').trim()) return null;
  return highlightSegments(quote, names);
}
