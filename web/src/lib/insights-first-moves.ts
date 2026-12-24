/**
 * The Overview's "what to do first" band (the owner's mockup, 1 Dec 2026):
 * the next goal, set as Competitors sets it (the same ranking and the same
 * math, so the two pages say the same thing), and up to three moves in a
 * fixed order: the AI platform where the brand right above you leads you
 * most (the leaderboard's lever), the topic where you trail its leader most
 * (Topics vs competitors), and the first item on Opportunities. Every figure
 * is one the page already read: no new read, no projection. A move whose
 * data isn't there is left out.
 */

import { rankWithYou } from '@/lib/competitors/grid-rank';
import {
  boardOf,
  nextGoal,
  platformLever,
  type Board,
  type BoardRow,
  type NextGoal,
  type PlatformLever,
  type ProviderShares,
} from '@/lib/competitors/next-goal';
import {
  opportunities,
  topicStandings,
  type Opportunity,
  type OpportunitySuggestion,
} from '@/lib/insights-opportunities';
import { topicHeatmap, type TopicCompetitors } from '@/lib/insights-topics';

/** A brand on the leaderboard (getCompetitorComparison's entries), yours among them. */
export interface RankedBrand {
  name: string;
  score: number | null;
  scoreChange: number | null;
  /** Prompts whose answers name it: under MIN_RANK_PROMPTS it isn't ranked. */
  visiblePrompts: number;
  isOwnBrand: boolean;
  /** The competitor's id; absent on your own entry. */
  competitorId?: string;
}

export interface FirstMovesInput {
  /** The leaderboard's brands, yours among them; null without a comparison. */
  brands: readonly RankedBrand[] | null;
  /** Each platform's share (0–100) of prompts whose answers name each brand. */
  providerRows: readonly ProviderShares[];
  /** A platform can be the lever only with enough answers (By AI platform's), as on the leaderboard. */
  eligible: (platform: string) => boolean;
  /**
   * Topics vs competitors as the page shows it: the topics, and its columns
   * (`'you'` and the trend's competitors). Null where the table isn't shown.
   */
  topicMap: { topics: TopicCompetitors[]; columns: { key: string; name: string }[] } | null;
  /** The Opportunities card's read, as the card ranks it; null where it isn't shown. */
  opportunities: {
    suggestions: OpportunitySuggestion[];
    trackedTopicIds: string[] | null;
    /** The heat map's data over every live competitor, for each topic's standing. */
    topics: TopicCompetitors[] | null;
    /** The trend's brands, for the names of the competitors leading topics. */
    entities: { key: string; name: string; isOwnBrand: boolean }[] | null;
  } | null;
  /**
   * Admins and managers: writing content and tracking prompts are theirs,
   * so for anyone else those two moves are left out.
   */
  canManage: boolean;
}

export type FirstMove =
  /** The platform where the rival right above you leads you most, and your strongest one when it isn't that. */
  | {
      kind: 'platform';
      lever: PlatformLever;
      rival: BoardRow;
      /** The rank the goal is about: the rival's, or the one you share with it. */
      rank: number;
      stronger: { platform: string; you: number } | null;
    }
  /** The topic where its leader's score is furthest above yours (20+ answers). */
  | {
      kind: 'topic';
      topicId: string;
      topic: string;
      you: number;
      leader: string;
      them: number;
    }
  /** Opportunities' first item: a topic's prompts, or one prompt, to track. */
  | { kind: 'opportunity'; item: Opportunity };

export interface FirstMoves {
  goal: NextGoal | null;
  /** Brands on the leaderboard, yours included: "#6 of 20". */
  count: number;
  moves: FirstMove[];
}

/** How the date range reads in "Since yesterday", "Since last week" and so on. */
export type SincePeriod = 'day' | 'week' | 'month' | 'other';

export function sincePeriod(preset: string): SincePeriod {
  if (preset === '24h') return 'day';
  if (preset === '7d') return 'week';
  return preset === '30d' ? 'month' : 'other';
}

/**
 * The board from a competitor comparison's brands (getCompetitorComparison),
 * yours among them, ranked by the grid's ranking (rankWithYou). The one
 * board both Visibility's band and Competitors' next goal are set from, so
 * the same comparison always gives the same goal on both pages.
 */
export function comparisonBoard(brands: readonly RankedBrand[]): Board {
  const own = brands.find((brand) => brand.isOwnBrand) ?? null;
  const rivals = brands.filter((brand) => !brand.isOwnBrand);
  return boardOf(
    rankWithYou(
      rivals,
      (brand) => ({ score: brand.score, visiblePrompts: brand.visiblePrompts }),
      (brand) => brand.name,
      own && { score: own.score, visiblePrompts: own.visiblePrompts },
    ),
    (brand) =>
      brand === null
        ? {
            id: null,
            name: own?.name ?? '',
            score: own?.score ?? null,
            scoreChange: own?.scoreChange ?? null,
          }
        : {
            id: brand.competitorId ?? brand.name,
            name: brand.name,
            score: brand.score,
            scoreChange: brand.scoreChange,
          },
  );
}

/** Move ①: the lever toward the rival above, with your strongest platform beside it. */
function platformMove(goal: NextGoal | null, input: FirstMovesInput): FirstMove | null {
  if (!goal || (goal.kind !== 'pass' && goal.kind !== 'level')) return null;
  const lever = platformLever(input.providerRows, goal.you.name, goal.rival.name, input.eligible);
  if (!lever) return null;
  let stronger: { platform: string; you: number } | null = null;
  for (const row of input.providerRows) {
    const platform = row.provider;
    if (platform === 'Unknown' || platform === lever.platform || !input.eligible(platform))
      continue;
    const you = Number(row[goal.you.name] ?? 0);
    if (
      you > lever.you &&
      (!stronger || you > stronger.you || (you === stronger.you && platform < stronger.platform))
    ) {
      stronger = { platform, you };
    }
  }
  return {
    kind: 'platform',
    lever,
    rival: goal.rival,
    rank: goal.kind === 'pass' ? goal.rival.rank : goal.you.rank,
    stronger,
  };
}

/** Move ②: the heat map's row you trail most (its rows put the biggest gap first). */
function topicMove(input: FirstMovesInput): FirstMove | null {
  const map = input.topicMap;
  if (!map || !input.canManage) return null;
  const keys = map.columns.map((column) => column.key);
  const youAt = keys.indexOf('you');
  if (youAt < 0) return null;
  const row = topicHeatmap(map.topics, keys).find((r) => r.status === 'behind');
  if (!row) return null;
  return {
    kind: 'topic',
    topicId: row.topicId,
    topic: row.name,
    you: row.scores[youAt],
    leader: map.columns.find((column) => column.key === row.leader)?.name ?? '',
    them: Math.max(...row.scores),
  };
}

/** Move ③: Opportunities' first item, ranked as the card ranks it. */
function opportunityMove(input: FirstMovesInput): FirstMove | null {
  const read = input.opportunities;
  if (!read || !input.canManage) return null;
  const names = Object.fromEntries(
    (read.entities ?? []).filter((e) => !e.isOwnBrand).map((e) => [e.key, e.name]),
  );
  const result = opportunities(
    read.suggestions,
    topicStandings(read.topics, names, read.trackedTopicIds && new Set(read.trackedTopicIds)),
  );
  return result.status === 'ready' && result.items.length > 0
    ? { kind: 'opportunity', item: result.items[0] }
    : null;
}

export function firstMoves(input: FirstMovesInput): FirstMoves {
  const goal = input.brands ? nextGoal(comparisonBoard(input.brands)) : null;
  const moves = [platformMove(goal, input), topicMove(input), opportunityMove(input)].filter(
    (move): move is FirstMove => move !== null,
  );
  return { goal, count: input.brands?.length ?? 0, moves };
}
