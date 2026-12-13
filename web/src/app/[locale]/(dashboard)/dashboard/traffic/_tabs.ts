/**
 * AI Traffic's tabs (the redesign: one long page split under its header).
 * The tab shown is in the address (`?tab=pages`), so a link or a reload opens
 * it again; Overview, the default, has no `tab`, so the page's older links
 * open it as before.
 */

export const TRAFFIC_TABS = [
  'overview',
  'pages',
  // Named Revenue ledger since the ledger came to its top (00612); the
  // address keeps `conversions`, so every link to it still opens it.
  'conversions',
  'google',
  'bots',
  'visits',
] as const;

export type TrafficTab = (typeof TRAFFIC_TABS)[number];

export const DEFAULT_TRAFFIC_TAB: TrafficTab = 'overview';

/**
 * A section's anchor (its heading's id, or a tab's own name) → the tab that
 * holds it, so a link to `#ai-bots-title` opens AI bots.
 */
const ANCHOR_TABS = new Map<string, TrafficTab>([
  ['revenue-ledger-title', 'conversions'],
  ['change-revenue-title', 'conversions'],
  ['ai-conversions-title', 'conversions'],
  ['ai-pipeline-title', 'conversions'],
  ['google-search-console-title', 'google'],
  ['ai-bots-title', 'bots'],
]);

function isTrafficTab(value: string | null | undefined): value is TrafficTab {
  return (TRAFFIC_TABS as readonly string[]).includes(value ?? '');
}

/**
 * The tab an address opens on: its `tab` when it names one, else the tab of
 * the section its hash points at, else Overview.
 */
export function trafficTabOf(search: string, hash = ''): TrafficTab {
  const named = new URLSearchParams(search).get('tab');
  if (isTrafficTab(named)) return named;
  let anchor = hash.replace(/^#/, '');
  try {
    anchor = decodeURIComponent(anchor);
  } catch {
    // A malformed hash names no section.
  }
  if (isTrafficTab(anchor)) return anchor;
  return ANCHOR_TABS.get(anchor) ?? DEFAULT_TRAFFIC_TAB;
}
