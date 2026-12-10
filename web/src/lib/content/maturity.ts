import { isSiteType } from './page-types';

/**
 * Content › Opportunities and Plan in a brand's first week (Action Center
 * maturity plan, PR 5): a Preview ranked on demand, then Firm once every
 * tracked prompt × platform has a week of answers. The server decides
 * (server/src/lib/opportunity-preview.js); these are what the pages show.
 */

/** An opportunity whose place changed when the ranking firmed up. */
export interface MaturityMove {
  id: string;
  title: string;
  from: number;
  to: number;
  /** Its prompts with answers, and those the brand showed up for. */
  prompts: number;
  seen: number;
  /** The competitor cited most in its answers, if any. */
  competitor: string | null;
}

/** What the Opportunities and Plan pages say about the ranking; null says nothing. */
export type OpportunityMaturity =
  | { state: 'preview'; days: number; need: number }
  | { state: 'firm'; need: number; firmedAt: string; moves: MaturityMove[] };

/** The site types the preview's example is written for, and the neutral one. */
export const PREVIEW_EXAMPLE_KEYS = ['ecommerce', 'b2b', 'b2c', 'app', 'none'] as const;
export type PreviewExampleKey = (typeof PREVIEW_EXAMPLE_KEYS)[number];

/**
 * Which example explains demand: the site type the brand set, else the
 * neutral one. A guessed type isn't used: an example that assumes a store
 * reads wrong to a brand that isn't one.
 */
export function previewExampleKey(siteType: string | null | undefined): PreviewExampleKey {
  return isSiteType(siteType) ? siteType : 'none';
}

/** Why a need moved when the ranking firmed up, as a message key and its values. */
export type MoveReason =
  | { key: 'reasonSeen'; values: { seen: number; prompts: number } }
  | { key: 'reasonFew'; values: { seen: number; prompts: number } }
  | { key: 'reasonUnseen'; values: { prompts: number } }
  | { key: 'reasonUnseenRival'; values: { prompts: number; competitor: string } }
  | { key: 'reasonOthers'; values: Record<string, never> };

/**
 * The answers' reason for a move: down because the brand already shows up
 * there, up because it shows up for few or none of the need's prompts.
 */
export function moveReason(move: MaturityMove): MoveReason {
  const { prompts, seen, competitor } = move;
  if (prompts <= 0) return { key: 'reasonOthers', values: {} };
  const down = move.to > move.from;
  if (down) {
    return seen > 0
      ? { key: 'reasonSeen', values: { seen, prompts } }
      : { key: 'reasonOthers', values: {} };
  }
  if (seen > 0) return { key: 'reasonFew', values: { seen, prompts } };
  return competitor
    ? { key: 'reasonUnseenRival', values: { prompts, competitor } }
    : { key: 'reasonUnseen', values: { prompts } };
}

/**
 * The notice the Plan shows: the same as Opportunities', when its rows come
 * from such opportunities (a Preview's from previews, a Firm one's from ones
 * firmed up); else none.
 */
export function planMaturity(
  maturity: OpportunityMaturity | null | undefined,
  rows: readonly { preview?: boolean; firmed?: boolean }[],
): OpportunityMaturity | null {
  if (!maturity) return null;
  const from =
    maturity.state === 'preview' ? rows.some((r) => r.preview) : rows.some((r) => r.firmed);
  return from ? maturity : null;
}
