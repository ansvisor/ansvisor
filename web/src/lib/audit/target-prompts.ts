/**
 * Plain helpers for a Site Audit page's Target prompts
 * (components/audit/target-prompts.tsx): kept out of the `'use server'`
 * actions file, whose every runtime export must be a server action.
 */

import type { TargetAnswerSpot, TargetSiteType } from '@/lib/actions/audit-target-prompts';

/** The copy a brand's kind of site reads: its own, or neutral wording when none is set. */
export type TargetCopyKind = 'ecommerce' | 'b2b' | 'b2c' | 'app' | 'neutral';

const SITE_TYPES = new Set<string>(['ecommerce', 'b2b', 'b2c', 'app']);

/** The copy for a brand's site type; neutral for none or one this doesn't know. */
export function targetCopyKind(siteType: TargetSiteType | string | undefined): TargetCopyKind {
  return siteType && SITE_TYPES.has(siteType) ? (siteType as TargetCopyKind) : 'neutral';
}

/** Suggestions shown before "Show more". */
export const SUGGESTIONS_SHOWN = 5;

/** A heading's tag as people read it: "H2". */
export function headingTag(level: number): string {
  return `H${Math.min(Math.max(Math.round(level) || 1, 1), 6)}`;
}

/** Where the answer is, as a message key under audit.targetPrompts.answer and its values. */
export function spotMessage(
  spot: TargetAnswerSpot | null,
): { key: 'underHeading' | 'intro' | 'rest'; values: Record<string, string> } | null {
  if (!spot) return null;
  if (spot.kind === 'heading') {
    return { key: 'underHeading', values: { tag: headingTag(spot.level), heading: spot.heading } };
  }
  return { key: spot.kind, values: {} };
}

/** A prompt's visibility as "x/n", or null before any answer. */
export function visibilityText(visibility: { mentioned: number; answers: number }): string | null {
  return visibility.answers > 0 ? `${visibility.mentioned}/${visibility.answers}` : null;
}
