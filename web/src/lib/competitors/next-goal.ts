/**
 * The Competitors page's next goal and Road to #1 (the owner's mockup,
 * 1 Dec 2026): who ranks right above the brand, how many points it takes to
 * pass them, the rivals within reach, the ones it passed against the period
 * before, and where the gap to its next rival is widest. Every figure is a
 * measured score or share the page already read (the grid's ranking,
 * getCompetitorComparison's scores, score changes and per-platform shares,
 * and the head-to-head's prompts): no projection.
 */

import { foldScores, type HeadToHeadGroup } from '@/lib/head-to-head';
import type { GridEntry } from './grid-rank';
import { LOW_SAMPLE_RUNS } from './prompt-engines';

/** A rival this many points ahead, or fewer, is within reach (Road to #1). */
export const NEAR_GAP = 4;

/** "Topics where you can pass them" lists at most this many. */
export const GOAL_TOPICS = 3;

/** A ranked brand on the board: a competitor, or the brand itself (id null). */
export interface BoardRow {
  /** The competitor's id; null for the brand ("You"). */
  id: string | null;
  name: string;
  score: number;
  rank: number;
  /** Score change against the window of the same length before; null without one. */
  scoreChange: number | null;
}

/**
 * The ranked brands, highest first, and where the brand stands: its row when
 * ranked, 'lowSample' when scored but named in too few prompts to rank,
 * 'none' without a score.
 */
export interface Board {
  rows: BoardRow[];
  you: BoardRow | 'lowSample' | 'none';
}

/** A difference of two scores, one decimal, as the scores read. */
const gapOf = (a: number, b: number) => Math.round((a - b) * 10) / 10;

/** The board from the grid's ranking (rankWithYou), its ranked entries only. */
export function boardOf<T>(
  entries: readonly GridEntry<T>[],
  infoOf: (item: T | null) => {
    id: string | null;
    name: string;
    score: number | null;
    scoreChange: number | null;
  },
): Board {
  const rows: BoardRow[] = [];
  let you: Board['you'] = 'none';
  for (const entry of entries) {
    const info = infoOf(entry.item);
    if (entry.rank !== null && info.score !== null) {
      const row = { ...info, score: info.score, rank: entry.rank };
      rows.push(row);
      if (entry.item === null) you = row;
    } else if (entry.item === null && entry.lowSample) {
      you = 'lowSample';
    }
  }
  return { rows, you };
}

export type NextGoal =
  /** Scored, but named in too few prompts to rank: no goal yet. */
  | { kind: 'lowSample' }
  /** First, with the nearest follower and how far behind it is. */
  | { kind: 'top'; you: BoardRow; follower: BoardRow; gap: number }
  /** On the same score as a rival: the place you share, held by the tie-break. */
  | { kind: 'level'; you: BoardRow; rival: BoardRow }
  /** The rival right above you, the points between you, and your score as a % of theirs. */
  | { kind: 'pass'; you: BoardRow; rival: BoardRow; gap: number; progress: number };

/**
 * The brand's next goal, or null when there is none to show: no score, or
 * first with no ranked competitor after it.
 */
export function nextGoal(board: Board): NextGoal | null {
  const { you } = board;
  if (you === 'none') return null;
  if (you === 'lowSample') return { kind: 'lowSample' };
  const others = board.rows.filter((row) => row.id !== null);
  // The ranking puts the brand first among equal scores: a rival on the
  // same score ranks right after it.
  const level = others.find((row) => gapOf(row.score, you.score) === 0);
  if (level) return { kind: 'level', you, rival: level };
  if (you.rank === 1) {
    const follower = others.find((row) => row.rank === 2);
    return follower ? { kind: 'top', you, follower, gap: gapOf(you.score, follower.score) } : null;
  }
  const rival = others.find((row) => row.rank === you.rank - 1);
  if (!rival) return null;
  const progress =
    rival.score > 0 ? Math.min(100, Math.max(0, Math.round((you.score / rival.score) * 100))) : 0;
  return { kind: 'pass', you, rival, gap: gapOf(rival.score, you.score), progress };
}

export interface Rung {
  row: BoardRow;
  /** Points between the rival and you. */
  gap: number;
  /** Within NEAR_GAP points. */
  near: boolean;
}

/**
 * The Road to #1: each brand ranked above you, the nearest first, with the
 * points it is ahead, and how many of them are within reach. Null when you
 * aren't ranked or are already first.
 */
export function roadToTop(board: Board): { you: BoardRow; rungs: Rung[]; near: number } | null {
  const { you } = board;
  if (typeof you === 'string' || you.rank === 1) return null;
  const rungs = board.rows
    .filter((row) => row.id !== null && row.rank < you.rank)
    .sort((a, b) => b.rank - a.rank)
    .map((row) => {
      const gap = gapOf(row.score, you.score);
      return { row, gap, near: gap <= NEAR_GAP };
    });
  if (rungs.length === 0) return null;
  return { you, rungs, near: rungs.filter((rung) => rung.near).length };
}

/**
 * The rivals you passed: ranked below you now, ahead of you in the window of
 * the same length before (each score less its change). Both changes must be
 * known; the nearest first.
 */
export function passedRivals(board: Board): BoardRow[] {
  const { you } = board;
  if (typeof you === 'string' || you.scoreChange === null) return [];
  const before = gapOf(you.score, you.scoreChange);
  return board.rows
    .filter(
      (row) =>
        row.id !== null &&
        row.rank > you.rank &&
        row.score < you.score &&
        row.scoreChange !== null &&
        gapOf(row.score, row.scoreChange) > before,
    )
    .sort((a, b) => a.rank - b.rank);
}

/** A platform's row: the share (0–100) of prompts whose answers name each brand. */
export type ProviderShares = { provider: string } & Record<string, string | number>;

export interface PlatformLever {
  platform: string;
  /** Your share and theirs, 0–100. */
  you: number;
  them: number;
}

/**
 * The platform where the rival's share leads yours most (getCompetitorComparison's
 * providerRows), among those `keep` allows (the plan's). Null when it leads on none.
 */
export function platformLever(
  rows: readonly ProviderShares[],
  youName: string,
  themName: string,
  keep: (platform: string) => boolean = () => true,
): PlatformLever | null {
  let best: PlatformLever | null = null;
  for (const row of rows) {
    if (row.provider === 'Unknown' || !keep(row.provider)) continue;
    const you = Number(row[youName] ?? 0);
    const them = Number(row[themName] ?? 0);
    if (!(them > you)) continue;
    const lead = them - you;
    const bestLead = best ? best.them - best.you : 0;
    if (!best || lead > bestLead || (lead === bestLead && row.provider < best.platform)) {
      best = { platform: row.provider, you, them };
    }
  }
  return best;
}

export interface TopicLever {
  topic: string;
  /** Both Visibility scores over the topic's answers, and yours less theirs. */
  you: number;
  them: number;
  diff: number;
}

/**
 * The topics where the rival scores higher (the head-to-head's prompts by
 * their topic), the widest gap first: a topic needs LOW_SAMPLE_RUNS runs or
 * more, so one answer can't put it here. Prompts without a topic are left out.
 */
export function trailingTopics(
  groups: readonly HeadToHeadGroup[],
  limit = GOAL_TOPICS,
): TopicLever[] {
  const byTopic = new Map<string, HeadToHeadGroup[]>();
  for (const group of groups) {
    const topic = group.promptCategory?.trim();
    if (!topic) continue;
    const items = byTopic.get(topic);
    if (items) items.push(group);
    else byTopic.set(topic, [group]);
  }
  return [...byTopic]
    .filter(([, items]) => items.reduce((sum, g) => sum + g.runs, 0) >= LOW_SAMPLE_RUNS)
    .map(([topic, items]) => {
      const { brandScore, competitorScore, diff } = foldScores(items);
      return { topic, you: brandScore, them: competitorScore, diff };
    })
    .filter((topic) => topic.diff < 0)
    .sort((a, b) => a.diff - b.diff || a.topic.localeCompare(b.topic))
    .slice(0, limit);
}
