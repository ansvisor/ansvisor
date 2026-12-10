/**
 * What a country or platform action's signal measured (AC queue 6, 12-10):
 * the country where AI names the brand least against the one where it names
 * it most (country_gap); the platform that names it least against the best
 * one (platform_gap); or a platform naming it less than the week before
 * (platform_slipping, platform_drop). Rates are percentages, as the signal
 * keeps them. Read from the signal row; no fetch and no model. The prompts
 * behind the gap are read as the action opens (work-context.js).
 */

import { cityFor } from '../../cities.js';
import { US_STATE_NAMES, parseLocation } from '../../locations.js';

/** The platform signals. */
export const PLATFORM_KINDS = Object.freeze(
  new Set(['platform_gap', 'platform_slipping', 'platform_drop']),
);

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);

/**
 * A tracking location's name in a locale: the country (`DE` → "Germany"),
 * the US state (`US-CA` → "California") or the city (`TR~ISTANBUL` →
 * "Istanbul"); the code itself when nothing names it.
 */
export function regionName(code, locale = 'en') {
  const raw = str(code);
  if (!raw) return null;
  const { country, state } = parseLocation(raw);
  if (!country) return raw;
  const city = raw.includes('~') ? cityFor(raw) : null;
  if (city) return city.name;
  if (state) return US_STATE_NAMES[state] ?? raw;
  try {
    return new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }).of(country) ?? raw;
  } catch {
    return raw;
  }
}

/**
 * `{ kind, place, best, now, before }`, or null with no country or platform
 * signal. `kind` is `country` (a region against the best one), `platformGap`
 * (a platform against the best one) or `platformFall` (a platform this week
 * against last); `place` the region code or platform slug; `best` the best
 * one's; `now` its rate; `before` the best one's rate, or last week's.
 */
export function placeFacts(payload = {}, signals = []) {
  const signal = list(signals).find(
    (s) => s && (s.kind === 'country_gap' || PLATFORM_KINDS.has(s.kind)),
  );
  if (!signal) return null;
  const p = signal.payload ?? {};
  const target = str(list(payload.targets)[0]?.id) || str(list(p.targets)[0]?.id);
  let kind = 'platformFall';
  if (signal.kind === 'country_gap') kind = 'country';
  else if (signal.kind === 'platform_gap') kind = 'platformGap';
  const place =
    kind === 'country'
      ? str(p.region) || str(payload.region) || target
      : str(p.platform) || str(payload.platform) || target;
  if (!place) return null;
  const best =
    kind === 'country'
      ? str(p.bestRegion) || null
      : kind === 'platformGap'
        ? str(p.bestPlatform) || str(payload.bestPlatform) || null
        : null;
  return {
    kind,
    place,
    best,
    now: num(signal.current_value),
    before: num(signal.previous_value),
  };
}
