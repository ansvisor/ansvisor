/**
 * The goal card's target (Playbooks decision 3, owner 2026-12-20): a number
 * to aim for, from the brand's own data, never a promise or a forecast. In
 * the goal's questions (its prompts' intents, OPTION_INTENTS), the brand's
 * share of the brand mentions over the last 7 days against each live
 * competitor's, as Overview's Share of funnel reads them
 * (insights_funnel_share_daily, lib/insights-funnel.ts). The target is the
 * share of the next brand above, as Competitors' next goal picks the rival
 * right above you; first already, it is to stay first. Goals with no rival
 * to measure (AI visits that become demos, how positively AI mentions you)
 * have no target from the data: the team may set one. Plain module, so the
 * page and its tests share it.
 */

import type { FunnelIntent } from '@/lib/insights-funnel';
import { shareOfVoice } from '@/lib/insights-kpis';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { OPTION_INTENTS } from './recommend';

/** The days of answers the target is read over, and needed before there is one. */
export const TARGET_DAYS = 7;

/** Goals whose measure has no competitor's level: only the team's own target. */
const NO_RIVAL_MEASURE = new Set(['demand', 'trust']);

/** A brand on the goal's questions: its name and share of the mentions, in %, one decimal. */
export interface TargetBrand {
  name: string;
  share: number;
}

export type GoalTarget =
  /** The goal's measure has no competitor's level: the team may set a target. */
  | { kind: 'manualOnly' }
  /** Fewer than TARGET_DAYS days since the first answer; `days` so far. */
  | { kind: 'waiting'; days: number }
  /** Too few answers in the goal's questions, or no brand named there. */
  | { kind: 'lowSample' }
  /** The brand right above you, and the points between you. */
  | { kind: 'pass'; you: number; rival: TargetBrand; gap: number }
  /** No brand above you: the nearest behind and how far, when one is named. */
  | { kind: 'first'; you: number; follower: TargetBrand | null; lead: number | null };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The whole UTC days the target is read over: the last TARGET_DAYS, today included. */
export function targetWindow(now: Date): { dayFrom: string; dayTo: string } {
  const day = (offset: number) =>
    new Date(now.getTime() - offset * 86_400_000).toISOString().slice(0, 10);
  return { dayFrom: day(TARGET_DAYS - 1), dayTo: day(0) };
}

/** Whole days since the first answer, or 0 without one. */
function daysOfData(firstAnswerAt: string | null, now: Date): number {
  if (!firstAnswerAt) return 0;
  const at = Date.parse(firstAnswerAt);
  if (Number.isNaN(at)) return 0;
  return Math.max(0, Math.floor((now.getTime() - at) / 86_400_000));
}

/**
 * The target from the data for `option`: `intents` are the window's sums by
 * intent (null when they couldn't be read), `names` the live competitors'
 * names by id (one without a name is left out).
 */
export function goalTarget({
  option,
  intents,
  names,
  firstAnswerAt,
  now,
}: {
  option: string;
  intents: readonly FunnelIntent[] | null;
  names: ReadonlyMap<string, string>;
  firstAnswerAt: string | null;
  now: Date;
}): GoalTarget | null {
  if (NO_RIVAL_MEASURE.has(option)) return { kind: 'manualOnly' };
  const wanted = OPTION_INTENTS[option] as readonly string[] | undefined;
  if (!wanted) return null;
  const days = daysOfData(firstAnswerAt, now);
  if (days < TARGET_DAYS) return { kind: 'waiting', days };
  if (!intents) return null;

  let answers = 0;
  let mentions = 0;
  const competitors = new Map<string, number>();
  for (const row of intents) {
    if (!row.intent || !wanted.includes(row.intent)) continue;
    answers += row.answers;
    mentions += row.mentions;
    for (const [id, count] of Object.entries(row.competitors)) {
      competitors.set(id, (competitors.get(id) ?? 0) + count);
    }
  }
  const competitorMentions = [...competitors.values()].reduce((a, b) => a + b, 0);
  const you = shareOfVoice(mentions, competitorMentions);
  if (answers < LOW_SAMPLE_ANSWERS || you === null) return { kind: 'lowSample' };

  const total = mentions + competitorMentions;
  const brands: TargetBrand[] = [];
  for (const [id, count] of competitors) {
    const name = names.get(id);
    if (name && count > 0) brands.push({ name, share: round1((count / total) * 100) });
  }
  // The nearest above (the smallest share over yours), then by name, so a tie always picks the same one.
  const above = brands
    .filter((b) => b.share > you)
    .sort((a, b) => a.share - b.share || a.name.localeCompare(b.name));
  if (above.length > 0) {
    const rival = above[0];
    return { kind: 'pass', you, rival, gap: round1(rival.share - you) };
  }
  const [follower] = brands.sort((a, b) => b.share - a.share || a.name.localeCompare(b.name));
  return {
    kind: 'first',
    you,
    follower: follower ?? null,
    lead: follower ? round1(you - follower.share) : null,
  };
}

/** A target the team typed, as kept: a share in %, over 0 and at most 100, one decimal; null otherwise. */
export function parseTeamTarget(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = round1(n);
  return rounded > 0 && rounded <= 100 ? rounded : null;
}
