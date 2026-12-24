/**
 * Visibility Overview's metric cards, pinned (owner, 6 Dec 2026): one row of
 * up to five cards the person picks, in the order they pinned them, and the
 * rest under "Show all". Kept on the person's profile (profiles.kpi_pins,
 * 00586) so every device shows the same row, and in this browser for the
 * first paint.
 */

/** Every card, in the order the rest are listed under "Show all". */
export const KPI_KEYS = [
  'visibility',
  'mentions',
  'citations',
  'netSentiment',
  'trackedPrompts',
  'trackedAnswers',
  'coverage',
  'shareOfVoice',
  'avgPosition',
  'citationRate',
  'firstPlace',
  'citationShare',
] as const;

export type KpiKey = (typeof KPI_KEYS)[number];

/** At most this many cards in the row. */
export const MAX_KPI_PINS = 5;

/**
 * Until the person pins: Tracked prompts and the AI answers they brought
 * (owner, 14 Dec 2026), then Visibility, Mentions and Citations. Coverage and
 * Net sentiment are under "Show all".
 */
export const DEFAULT_KPI_PINS: readonly KpiKey[] = [
  'trackedPrompts',
  'trackedAnswers',
  'visibility',
  'mentions',
  'citations',
];

/** The browser's copy, read before the profile answers so the row doesn't jump. */
export const KPI_PINS_STORAGE_KEY = 'ansvisor.insights.kpiPins';

/**
 * Set in this browser once a row has had Tracked AI answers placed in it
 * (placeTrackedAnswers), so a person who unpins the card keeps it unpinned.
 */
export const TRACKED_ANSWERS_PLACED_KEY = 'ansvisor.insights.kpiPins.trackedAnswersPlaced';

/**
 * A row pinned before Tracked AI answers existed: the card goes right after
 * Tracked prompts, once (owner, 14 Dec 2026), and a full row's last card
 * moves down to "Show all". Pinning it would have put it last and moved
 * the oldest pin, Tracked prompts itself, down. Null when there is nothing
 * to place: no Tracked prompts in the row, or the card already in it.
 */
export function placeTrackedAnswers(pins: readonly KpiKey[]): KpiKey[] | null {
  const at = pins.indexOf('trackedPrompts');
  if (at === -1 || pins.includes('trackedAnswers')) return null;
  return [...pins.slice(0, at + 1), 'trackedAnswers' as const, ...pins.slice(at + 1)].slice(
    0,
    MAX_KPI_PINS,
  );
}

export function isKpiKey(value: unknown): value is KpiKey {
  return typeof value === 'string' && (KPI_KEYS as readonly string[]).includes(value);
}

/**
 * A saved list as the row can show it: known cards only, each once, at most
 * five; null when nothing usable is left (the defaults apply).
 */
export function normalizeKpiPins(raw: unknown): KpiKey[] | null {
  if (!Array.isArray(raw)) return null;
  const pins: KpiKey[] = [];
  for (const key of raw) {
    if (isKpiKey(key) && !pins.includes(key)) pins.push(key);
    if (pins.length === MAX_KPI_PINS) break;
  }
  return pins.length > 0 ? pins : null;
}

export type KpiPinChange =
  | { kind: 'pinned'; pins: KpiKey[]; key: KpiKey; replaced: KpiKey | null }
  | { kind: 'unpinned'; pins: KpiKey[]; key: KpiKey }
  /** The last card stays: the row is never empty. */
  | { kind: 'kept'; pins: KpiKey[]; key: KpiKey };

/**
 * Pins a card to the row's end, or takes it out. A sixth pin moves the
 * oldest one down, as the trend chart's Pin does.
 */
export function toggleKpiPin(pins: readonly KpiKey[], key: KpiKey): KpiPinChange {
  if (pins.includes(key)) {
    if (pins.length === 1) return { kind: 'kept', pins: [...pins], key };
    return { kind: 'unpinned', pins: pins.filter((p) => p !== key), key };
  }
  const next = [...pins, key];
  const replaced = next.length > MAX_KPI_PINS ? next.shift()! : null;
  return { kind: 'pinned', pins: next, key, replaced };
}

/** The cards that aren't pinned, in their usual order. */
export function unpinnedKpis(pins: readonly KpiKey[]): KpiKey[] {
  return KPI_KEYS.filter((key) => !pins.includes(key));
}

/**
 * The rail's order after the pinned cards (owner, 21 Dec 2026): share of
 * voice and the rates, Named first, and Net sentiment last, never among the
 * first five.
 */
export const KPI_RAIL_REST: readonly KpiKey[] = [
  'trackedPrompts',
  'trackedAnswers',
  'visibility',
  'mentions',
  'citations',
  'shareOfVoice',
  'avgPosition',
  'coverage',
  'citationRate',
  'citationShare',
  'firstPlace',
  'netSentiment',
];

/**
 * Every card on one rail: the pinned ones first, in their order, then the
 * rest in KPI_RAIL_REST's; Net sentiment always last, pinned or not.
 */
export function kpiRail(pins: readonly KpiKey[]): KpiKey[] {
  const first: KpiKey[] = pins.filter((key) => key !== 'netSentiment');
  return [
    ...first,
    ...KPI_RAIL_REST.filter((key) => !first.includes(key) && key !== 'netSentiment'),
    'netSentiment',
  ];
}
