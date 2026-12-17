/**
 * A brand's other names (00575): names AI answers may use for it, such as its
 * name without a legal suffix. Tracking counts an answer naming one as a
 * mention of the brand (server/src/lib/brand-aliases.js, whose limits these
 * mirror). Settings › General saves them as one comma-separated field.
 */

export const MAX_BRAND_ALIASES = 20;
export const MAX_BRAND_ALIAS_LENGTH = 100;

/**
 * The names as they're saved: trimmed, each once (case aside), none shorter
 * than 2 characters or longer than the limit, at most MAX_BRAND_ALIASES.
 */
export function cleanBrandAliases(raw: readonly unknown[] | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw ?? []) {
    const alias = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
    const key = alias.toLowerCase();
    if ([...alias].length < 2 || alias.length > MAX_BRAND_ALIAS_LENGTH || seen.has(key)) continue;
    seen.add(key);
    out.push(alias);
    if (out.length >= MAX_BRAND_ALIASES) break;
  }
  return out;
}

/**
 * A name without its notes in brackets: "Lacoste (Eren)" → "Lacoste", which
 * tracking matches as the brand's name too (server/src/lib/brand-aliases.js).
 */
export function withoutBracketNote(name: string | null | undefined): string {
  return String(name ?? '')
    .replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The comma-separated field as names ("Acme, Acme Store" → ["Acme", "Acme Store"]). */
export function parseBrandAliases(text: string): string[] {
  return cleanBrandAliases(text.split(/[,،、，]/));
}

/** Whether two lists hold the same names, in the same order. */
export function sameBrandAliases(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, i) => name === b[i]);
}
