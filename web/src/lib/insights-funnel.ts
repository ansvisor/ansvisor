import { FUNNEL_STAGES, stageOfIntent, type FunnelStage } from '@/lib/funnel-stages';
import { shareOfVoice } from '@/lib/insights-kpis';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';

/**
 * Overview's "Share of funnel" (development plan 03): at each funnel stage
 * (lib/funnel-stages), your share of the brand mentions against the stage's
 * leader. The share is Share of voice's: your mentions over yours plus every
 * live competitor's. Built from insights_funnel_share_daily (00590), which
 * sums the prompt-grain rollups by prompt intent.
 */

/** One intent's sums, as the read returns them; `intent` null for prompts with none yet. */
export interface FunnelIntent {
  intent: string | null;
  prompts: number;
  answers: number;
  /** Your mentions. */
  mentions: number;
  /** Each live competitor's mentions, by id. A plain object, as it crosses the server action boundary. */
  competitors: Record<string, number>;
}

const num = (v: unknown): number => Number(v ?? 0) || 0;

/** The RPC payload, or null when the rollups behind it aren't backfilled. */
export function parseFunnelShare(raw: unknown): FunnelIntent[] | null {
  const r = raw as { complete?: boolean; intents?: Record<string, unknown>[] } | null;
  if (!r || r.complete !== true) return null;
  return (r.intents ?? []).map((row) => ({
    intent: typeof row.intent === 'string' ? row.intent : null,
    prompts: num(row.prompts),
    answers: num(row.answers),
    mentions: num(row.mentions),
    competitors: Object.fromEntries(
      (Array.isArray(row.competitors) ? (row.competitors as Record<string, unknown>[]) : []).map(
        (c) => [String(c.competitor_id), num(c.mentions)],
      ),
    ),
  }));
}

export interface FunnelStageShare {
  stage: FunnelStage;
  prompts: number;
  answers: number;
  /** Your share of the stage's brand mentions, one decimal; null when no brand was named there. */
  you: number | null;
  /** The competitor named most at the stage, and its share; null when none was named. */
  leader: { competitorId: string; share: number } | null;
  /**
   * 'lead': no competitor has a bigger share; 'behind': `gap` points behind
   * the leader; 'lowSample': too few answers for a gap; 'none': no prompt
   * at the stage answered, or no brand named.
   */
  status: 'lead' | 'behind' | 'lowSample' | 'none';
  /** Points behind the leader, one decimal, when behind. */
  gap: number | null;
  /**
   * Your share's change in points against the previous period, one decimal.
   * Null without a previous period, or when either period has too few
   * answers (or no brand named) to compare.
   */
  change: number | null;
}

export interface FunnelShare {
  /** Learn, Compare and Choose, in that order, each present. */
  stages: FunnelStageShare[];
  /** Answered prompts in no stage: no intent read yet. */
  unstagedPrompts: number;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The stages' shares, from the read's intents, and, with the previous
 * period's intents, each stage's change in your share.
 */
export function funnelShare(
  intents: readonly FunnelIntent[],
  previous?: readonly FunnelIntent[] | null,
): FunnelShare {
  const { stages, unstagedPrompts } = stageShares(intents);
  const before = previous ? stageShares(previous).stages : null;
  return {
    stages: stages.map((s, i) => ({ ...s, change: shareChange(s, before?.[i]) })),
    unstagedPrompts,
  };
}

/** Whether a stage has enough answers, and a brand named, to compare. */
const comparable = (s: Omit<FunnelStageShare, 'change'>): s is typeof s & { you: number } =>
  s.status === 'lead' || s.status === 'behind';

/** Your share's change at a stage, in points; null when either period can't be compared. */
function shareChange(
  now: Omit<FunnelStageShare, 'change'>,
  before: Omit<FunnelStageShare, 'change'> | undefined,
): number | null {
  if (!before || !comparable(now) || !comparable(before)) return null;
  return round1(now.you - before.you);
}

/** Each stage's shares, before any comparison. */
function stageShares(intents: readonly FunnelIntent[]): {
  stages: Omit<FunnelStageShare, 'change'>[];
  unstagedPrompts: number;
} {
  const sums = new Map<
    FunnelStage,
    { prompts: number; answers: number; mentions: number; competitors: Map<string, number> }
  >(
    FUNNEL_STAGES.map((stage) => [
      stage,
      { prompts: 0, answers: 0, mentions: 0, competitors: new Map() },
    ]),
  );
  let unstagedPrompts = 0;
  for (const row of intents) {
    const stage = stageOfIntent(row.intent);
    if (!stage) {
      unstagedPrompts += row.prompts;
      continue;
    }
    const sum = sums.get(stage)!;
    sum.prompts += row.prompts;
    sum.answers += row.answers;
    sum.mentions += row.mentions;
    for (const [id, mentions] of Object.entries(row.competitors)) {
      sum.competitors.set(id, (sum.competitors.get(id) ?? 0) + mentions);
    }
  }

  const stages = FUNNEL_STAGES.map((stage): Omit<FunnelStageShare, 'change'> => {
    const sum = sums.get(stage)!;
    const competitorMentions = [...sum.competitors.values()].reduce((a, b) => a + b, 0);
    const total = sum.mentions + competitorMentions;
    const you = shareOfVoice(sum.mentions, competitorMentions);
    // The most named, then the id, so a tie always picks the same one.
    const [top] = [...sum.competitors.entries()]
      .filter(([, mentions]) => mentions > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const leader =
      top && total > 0 ? { competitorId: top[0], share: round1((top[1] / total) * 100) } : null;
    const base = { stage, prompts: sum.prompts, answers: sum.answers, you, leader };
    if (sum.prompts === 0 || you === null) return { ...base, status: 'none', gap: null };
    if (sum.answers < LOW_SAMPLE_ANSWERS) return { ...base, status: 'lowSample', gap: null };
    if (!leader || you >= leader.share) return { ...base, status: 'lead', gap: null };
    return { ...base, status: 'behind', gap: round1(leader.share - you) };
  });
  return { stages, unstagedPrompts };
}

/** Whether any answered prompt has a stage: without one the card has nothing to show. */
export function hasStagedPrompts(share: FunnelShare): boolean {
  return share.stages.some((s) => s.prompts > 0);
}
