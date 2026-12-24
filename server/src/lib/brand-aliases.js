/**
 * The names an answer may call the brand by (00575). Answers name a brand as
 * people do: "Lacoste" for a brand saved as "Lacoste (Eren)", "Acme" for
 * "Acme Inc.". Counted on the saved name alone, those answers showed no
 * mention. The brand is now matched by:
 *
 *   - its name, as always;
 *   - its name without a note in brackets ("Lacoste (Eren)" → "Lacoste");
 *   - its other names, saved in Settings › General (brands.aliases).
 *
 * A competitor's merged names (00543, competitor-aliases.js) count for it the
 * same way. Pure: brand-aliases-read.js reads the saved names.
 */

/** At most this many other names, each at most this long, as the app saves them. */
export const MAX_BRAND_ALIASES = 20;
export const MAX_BRAND_ALIAS_LENGTH = 100;

/** A name without its notes in brackets: "Lacoste (Eren)" → "Lacoste". */
export function withoutBracketNote(name) {
  return String(name ?? '')
    .replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Saved other names as they're matched: trimmed, each once (case aside), none
 * shorter than 2 characters (a letter alone would match everywhere) or longer
 * than the limit, at most MAX_BRAND_ALIASES of them.
 */
export function cleanBrandAliases(raw) {
  const seen = new Set();
  const out = [];
  for (const value of Array.isArray(raw) ? raw : []) {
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
 * Every name the brand is matched by: its name first, then its name without a
 * bracketed note and its other names, each once (case aside).
 *
 * @param {{ brandName?: string, aliases?: string[] }} brand
 */
export function ownBrandNames(brand) {
  const name = String(brand?.brandName ?? '').trim();
  const out = name ? [name] : [];
  const seen = new Set(out.map((n) => n.toLowerCase()));
  for (const other of [withoutBracketNote(name), ...cleanBrandAliases(brand?.aliases)]) {
    const key = other.toLowerCase();
    if (!other || seen.has(key)) continue;
    seen.add(key);
    out.push(other);
  }
  return out;
}
