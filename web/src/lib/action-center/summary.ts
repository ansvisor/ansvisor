import type { ThisMonthWork } from '@/lib/insights-this-month';

/** Actions › Summary's figures for the month so far (lib/actions/actions-summary.ts). */
export interface ActionsSummary {
  /** Actions that came in this month, from the nightly run, agents or people. */
  came: number;
  /** Actions someone took on this month: accepted, or sent by a person (00644). */
  accepted: number;
  /** Open actions now stale (00432) or past their due day. */
  stuck: number;
  /** The month's completed work: who did it and what it measurably changed. */
  work: ThisMonthWork;
}

export type ActionsSummaryResult = { ok: true; summary: ActionsSummary } | { ok: false };

/** Who did the month's completed work: agents alone, agents with a person, the team. */
export function workSplit(work: Pick<ThisMonthWork, 'byAgents' | 'withYou' | 'withAgentHelp'>) {
  const helped = Math.min(work.withAgentHelp, work.withYou);
  return { agents: work.byAgents, helped, team: Math.max(0, work.withYou - helped) };
}

/** Each part's share of the bar, in whole percents that add up to 100 (0s when nothing was done). */
export function splitPercents(split: { agents: number; helped: number; team: number }) {
  const total = split.agents + split.helped + split.team;
  if (total === 0) return { agents: 0, helped: 0, team: 0 };
  const agents = Math.round((split.agents / total) * 100);
  const helped = Math.round((split.helped / total) * 100);
  return { agents, helped, team: Math.max(0, 100 - agents - helped) };
}
