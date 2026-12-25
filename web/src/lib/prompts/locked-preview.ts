import { gscSourceData } from '@/lib/prompt-suggestion-source';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';

/**
 * The locked preview at the plan's prompt limit (#3810, owner's mockup of
 * 2026-12-25). Once a workspace tracks every prompt its plan allows, the
 * Suggestions list keeps its first few rows readable and locks the rest: a
 * locked row's text, topic, reason and source details are replaced on the
 * server, so the real prompt never reaches the page or the action's answer.
 * Only its funnel stage stays. A card under them sells the upgrade with
 * figures from data the brand already has (no model call).
 */

/** How many suggestions stay readable at the limit. */
export const LOCKED_PREVIEW_READABLE = 3;

/** How long "Not now" folds the card to one line. */
export const LOCKED_PREVIEW_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A locked row's text: blocks of a fixed length, picked by the row's place,
 * so neither the words nor their length come from the real prompt.
 */
const PLACEHOLDERS = [
  '██████ ████ ███████ ███████ ████',
  '████ ██ ███ ████ ███████ █████ ███ ██████',
  '███████ ████ ███ ████████',
  '████ ███████ ████ █████ ██ ████',
];

export function lockedPlaceholder(index: number): string {
  return PLACEHOLDERS[index % PLACEHOLDERS.length];
}

/** What the card under the locked rows says, all counted over the locked rows. */
export interface LockedPreview {
  /** How many suggestions are locked. */
  count: number;
  /** The prompts the plan tracks: the limit reached. */
  maxPrompts: number;
  /** Locked suggestions written for the Choose (BOFU) stage. */
  bofu: number;
  /** Google impressions a month behind the locked Search Console suggestions. */
  googleDemand: number;
  /** Locked suggestions that name one of the brand's competitors. */
  namesRival: number;
}

/** Whether `text` names `name` as a whole word, in any case and script. */
export function namesCompetitor(text: string, name: string): boolean {
  const needle = name.trim();
  if (needle.length < 2) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

/** A fixed order (newest first, then by id), so the same rows stay readable on every read. */
function byNewest(a: PromptSuggestion, b: PromptSuggestion): number {
  const at = Date.parse(b.generatedAt) - Date.parse(a.generatedAt);
  if (at !== 0 && !Number.isNaN(at)) return at;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The list as the page gets it at the limit: the first LOCKED_PREVIEW_READABLE
 * as they are, every other one locked (its text a placeholder, only its
 * funnel stage and source kept), with the card's figures. Nothing is locked
 * when the list is no longer than the readable rows.
 */
export function lockSuggestions(
  list: readonly PromptSuggestion[],
  { maxPrompts, competitorNames }: { maxPrompts: number; competitorNames: readonly string[] },
): { suggestions: PromptSuggestion[]; lockedPreview: LockedPreview | null } {
  const ordered = [...list].sort(byNewest);
  if (ordered.length <= LOCKED_PREVIEW_READABLE) {
    return { suggestions: ordered, lockedPreview: null };
  }
  const readable = ordered.slice(0, LOCKED_PREVIEW_READABLE);
  const hidden = ordered.slice(LOCKED_PREVIEW_READABLE);
  const preview: LockedPreview = {
    count: hidden.length,
    maxPrompts,
    bofu: 0,
    googleDemand: 0,
    namesRival: 0,
  };
  for (const s of hidden) {
    if (s.funnelStage === 'choose') preview.bofu += 1;
    const impressions = gscSourceData(s)?.impressions;
    if (typeof impressions === 'number' && Number.isFinite(impressions) && impressions > 0) {
      preview.googleDemand += impressions;
    }
    if (competitorNames.some((name) => namesCompetitor(s.suggestedText, name))) {
      preview.namesRival += 1;
    }
  }
  const locked = hidden.map(
    (s, i): PromptSuggestion => ({
      id: s.id,
      brandId: s.brandId,
      suggestedText: lockedPlaceholder(i),
      topicName: null,
      topicId: null,
      reason: null,
      estVolume: null,
      relevance: null,
      source: s.source,
      sourceData: null,
      funnelStage: s.funnelStage ?? null,
      keywordImportId: s.keywordImportId ?? null,
      status: s.status,
      generatedAt: s.generatedAt,
      expiresAt: s.expiresAt,
      locked: true,
    }),
  );
  return { suggestions: [...readable, ...locked], lockedPreview: preview };
}
