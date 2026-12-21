/**
 * The AI share of voice card on Visibility's Overview (owner's mockup,
 * 21 Dec 2026): each tracked brand's share of every tracked brand's
 * mentions, as a donut and a leaderboard. A plain module: the card and its
 * tests import it.
 */
import type { CompetitorComparisonEntry } from '@/lib/actions/tracking';

/** Brands the donut names; the rest are one "Others" slice. */
export const SOV_SLICES = 5;

/**
 * The rivals' colours, in order of share: platform-colors.ts's earth tones,
 * which read on both themes. Yours is the theme's ink.
 */
export const RIVAL_COLORS = ['#3f6f68', '#c2603f', '#5f7f9a', '#8c5e73', '#7a8450'] as const;
export const YOU_COLOR = 'var(--primary)';
export const OTHERS_COLOR = 'var(--muted-foreground)';

export interface SovRow {
  name: string;
  isOwnBrand: boolean;
  competitorId?: string;
  mentions: number;
  /** Share of every tracked brand's mentions, 0–100. */
  share: number;
  /** In points against the previous period; null without one. */
  change: number | null;
  /** Prompts it leads on; null when not read. */
  leads: number | null;
  color: string;
}

export interface SovSlice {
  /** A brand's name; null for "Others". */
  name: string | null;
  isOwnBrand: boolean;
  share: number;
  color: string;
}

/**
 * Every brand by share, highest first (yours first on a tie), each with its
 * colour; null when no brand is named at all.
 */
export function sovRows(brands: readonly CompetitorComparisonEntry[]): SovRow[] | null {
  const total = brands.reduce((sum, b) => sum + b.totalMentions, 0);
  if (total <= 0) return null;
  const rows = brands
    .map((b) => ({
      name: b.name,
      isOwnBrand: b.isOwnBrand,
      competitorId: b.competitorId,
      mentions: b.totalMentions,
      share: (b.totalMentions * 100) / total,
      change: b.shareChange ?? null,
      leads: b.leadPrompts ?? null,
      color: '',
    }))
    .sort((a, b) => b.share - a.share || Number(b.isOwnBrand) - Number(a.isOwnBrand));
  let rival = 0;
  for (const row of rows) {
    row.color = row.isOwnBrand
      ? YOU_COLOR
      : (RIVAL_COLORS[rival++] ?? RIVAL_COLORS[RIVAL_COLORS.length - 1]);
  }
  return rows;
}

/**
 * The donut: the first SOV_SLICES brands, yours always among them, and the
 * rest as "Others".
 */
export function sovSlices(rows: readonly SovRow[]): SovSlice[] {
  const named = rows.slice(0, SOV_SLICES);
  const own = rows.find((r) => r.isOwnBrand);
  if (own && !named.includes(own)) named.splice(SOV_SLICES - 1, 1, own);
  const rest = rows.filter((r) => !named.includes(r)).reduce((sum, r) => sum + r.share, 0);
  const slices: SovSlice[] = named.map((r) => ({
    name: r.name,
    isOwnBrand: r.isOwnBrand,
    share: r.share,
    color: r.color,
  }));
  if (rest > 0) slices.push({ name: null, isOwnBrand: false, share: rest, color: OTHERS_COLOR });
  return slices;
}

/**
 * The next step under the board: the rival that leads on the most prompts,
 * when it leads on more than you; null otherwise.
 */
export function sovNextStep(rows: readonly SovRow[]): { name: string; prompts: number } | null {
  const own = rows.find((r) => r.isOwnBrand);
  let top: SovRow | null = null;
  for (const r of rows) {
    if (r.isOwnBrand || r.leads === null) continue;
    if (!top || r.leads > (top.leads ?? 0)) top = r;
  }
  if (!top || !top.leads || top.leads <= (own?.leads ?? 0)) return null;
  return { name: top.name, prompts: top.leads };
}
