import {
  samePromptChanges,
  type SamePromptChanges,
  type SamePromptComparison,
} from '@/lib/insights-same-prompts';
import type { ReportPayload } from '@/lib/actions/reports';

/**
 * A report's changes over the prompts answered in both periods, as Overview's
 * "Same prompts" measures them. Over every prompt, adding prompts reads as the
 * brand rising or falling: a brand that tripled its list was told its
 * citations had collapsed.
 */

/** What a report says about the prompts behind its changes. */
export interface ReportPromptComparison {
  /** Prompts answered in both periods: the ones every change is measured on. */
  samePrompts: number;
  /** Prompts answered only in this period. */
  newPrompts: number;
  /** Prompts answered only in the period before. */
  droppedPrompts: number;
  /** The Visibility score on the shared prompts in each period, and its change in points. */
  visibilityNow: number | null;
  visibilityBefore: number | null;
  visibilityChange: number | null;
}

type Snapshot = Omit<ReportPayload, 'summaryText'>;

/**
 * Whether prompts came or went between the two periods. Not for a brand with
 * nothing in the period before: it has no list to compare with.
 */
export function promptListChanged(
  comparison:
    | Pick<ReportPromptComparison, 'samePrompts' | 'newPrompts' | 'droppedPrompts'>
    | null
    | undefined,
): boolean {
  if (!comparison) return false;
  const { samePrompts, newPrompts, droppedPrompts } = comparison;
  return samePrompts + droppedPrompts > 0 && newPrompts + droppedPrompts > 0;
}

/** A topic's score change on the prompts of it answered in both periods, in points. */
export function topicChange(same: SamePromptComparison | null): number | null {
  return same && samePromptChanges(same).visibility.change;
}

/**
 * The gathered figures with their changes measured on the shared prompts. The
 * figures themselves still cover every prompt. Topics are measured where they
 * are read. Without a usable comparison everything stays as it was read.
 */
export function withSamePromptChanges<T extends Snapshot>(
  gathered: T,
  same: SamePromptComparison | null,
): T {
  if (!same) return gathered;
  const changes: SamePromptChanges = samePromptChanges(same);
  const { insights, shareOfVoice, competitors } = gathered;
  if (!insights && !shareOfVoice && !competitors && !gathered.topicPerformance) return gathered;
  return {
    ...gathered,
    promptComparison: {
      samePrompts: same.samePrompts,
      newPrompts: same.newPrompts,
      droppedPrompts: same.droppedPrompts,
      visibilityNow: changes.visibility.cur,
      visibilityBefore: changes.visibility.prev,
      visibilityChange: changes.visibility.change,
    },
    ...(insights
      ? {
          insights: {
            ...insights,
            answersChange: changes.answersChange,
            mentionsChange: changes.mentionsChange,
            citationsChange: changes.citationsChange,
            sentimentChange: changes.sentimentChange,
            netSentimentChange: changes.netSentimentChange,
            avgPositionChange: changes.avgPositionChange,
            citationRateChange: changes.citationRateChange,
            firstPlaceChange: changes.firstPlaceChange,
            citationShareChange: changes.citationShareChange,
          },
        }
      : {}),
    ...(shareOfVoice
      ? { shareOfVoice: { ...shareOfVoice, overallSovChange: changes.shareOfVoiceChange } }
      : {}),
    ...(competitors
      ? {
          competitors: competitors.map((entry) => ({
            ...entry,
            scoreChange: entry.isOwnBrand
              ? changes.visibility.change
              : entry.competitorId
                ? changes.competitorChange(entry.competitorId)
                : null,
          })),
        }
      : {}),
  };
}

/**
 * The snapshot as the summary is written from. When the prompt list changed,
 * it leaves out the figures that mix the two lists, so the prose can't tell
 * the change of list as a rise or a fall: the daily trend, whose first and
 * last days asked different prompts, the older intensity score's change, a
 * competitor's older change, and the previous period's totals.
 */
export function summarySnapshot(snapshot: Snapshot): Snapshot {
  if (!promptListChanged(snapshot.promptComparison)) return snapshot;
  const { insights, competitors } = snapshot;
  return {
    ...snapshot,
    visibilityTrend: undefined,
    ...(insights
      ? {
          insights: {
            ...insights,
            visibilityChange: null,
            // 0 stays: it says the period's figures are new growth from none.
            prevMentions: insights.prevMentions === 0 ? 0 : null,
            prevCitations: insights.prevCitations === 0 ? 0 : null,
          },
        }
      : {}),
    ...(competitors
      ? { competitors: competitors.map((c) => ({ ...c, change: null, shareChange: null })) }
      : {}),
  };
}
