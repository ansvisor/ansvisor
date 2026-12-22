/**
 * Stored data as an agent reads it, without estimated AI searches (owner,
 * 2026-12-14: no AI volume number reaches a user or an agent; a Demand level,
 * High / Medium / Low, takes their place). The estimates stay in the rows
 * for ranking, and are left out where Chat and the MCP hand a payload on as
 * it is stored:
 *
 * - a signal's prompt targets' `volume`;
 * - a topic opportunity's `demand` (its suggestions' guesses added up) and
 *   each suggestion's `volume`;
 * - a play's `share` of the searches (`play.reasons`, `play.supporting`);
 * - a content opportunity's `estAiVolume` and `questionVolume`.
 *
 * A Demand level (a word) and every other number are kept.
 */
const AI_VOLUME_KEYS = new Set([
  'volume',
  'estAiVolume',
  'est_ai_volume',
  'estVolume',
  'est_volume',
  'questionVolume',
]);

export function withoutAiVolumes<T>(value: T): T {
  return strip(value, false) as T;
}

function strip(value: unknown, inPlay: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => strip(item, inPlay));
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const number = typeof item === 'number';
    if (number && AI_VOLUME_KEYS.has(key)) continue;
    // A topic opportunity's demand is a sum of guessed searches; a level is a word.
    if (number && key === 'demand') continue;
    if (number && inPlay && key === 'share') continue;
    out[key] = strip(item, inPlay || key === 'play');
  }
  return out;
}
