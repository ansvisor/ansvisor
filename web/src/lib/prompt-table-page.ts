/**
 * One page of the Tracked Prompts table, built on the server (Scale PR 5).
 *
 * A brand with thousands of prompts no longer sends its whole roster to the
 * browser: the server reads it as the page does today (getPromptsPageData),
 * runs the same search, filters and order (prompt-table.ts), and answers the
 * rows of one page with their figures, how many rows match, and the counts
 * the filter menus show. Pure: the route caches the read and calls this.
 */

import type { PromptsPageData } from '@/lib/actions/prompt';
import { stageOfIntent, type FunnelStage } from '@/lib/funnel-stages';
import { promptDemandDetails, type PromptDemandDetail } from '@/lib/prompt-demand-level';
import { stageSummaries, type StageFilter, type StageSummary } from '@/lib/prompt-stage-filter';
import { matrixLocations } from '@/lib/prompt-location-matrix';
import { countByStatus, promptStatus, type PromptStatusFilter } from '@/lib/prompt-status';
import type { PromptMoveSets } from '@/lib/prompt-moves';
import { unsteadyByPrompt } from '@/lib/unsteady-prompts';
import { countPlatforms, platformPrompts } from '@/lib/prompt-platform-filter';
import {
  countPerformance,
  isMoveFilter,
  orderPrompts,
  performancePrompts,
  searchPrompts,
  stagePrompts,
  tagOptionsOf,
  type PerformanceFilter,
  type FrequencyFilter,
  type WorkFilter,
} from '@/lib/prompt-table';
import {
  countOrigins,
  originPrompts,
  type PromptOriginId,
  type PromptOrigins,
} from '@/lib/prompt-origin';
import type { SortDir } from '@/app/[locale]/(dashboard)/dashboard/prompts/prompt-sort';
import type { Prompt, PromptVolume } from '@/types';

export interface PromptTableQuery {
  /** 0-based. A page past the last shows the last. */
  page: number;
  pageSize: number;
  search: string;
  status: PromptStatusFilter;
  work: WorkFilter;
  /** Absent for All. */
  frequency?: FrequencyFilter;
  tags: string[];
  tagMatch: 'all' | 'any';
  stage: StageFilter;
  performance: PerformanceFilter;
  /** The URL's `sort`; null until a header is clicked. */
  sort: string | null;
  dir: SortDir;
  board: boolean;
  /**
   * The platform filter: only the prompts tracking it. The caller gives
   * that platform's figures in `data` (platformFigures). Absent or null:
   * every platform.
   */
  platform?: string | null;
  /** The source filter: only the prompts added from it (prompt-origin.ts). */
  source?: PromptOriginId | null;
  /** The Source column or its filter is on: the page's sources and their counts come too. */
  sources?: boolean;
}

/** Whether a query's rows or their order follow the volumes: the stages, their sort and the Demand sort. */
export function needsVolumes(query: Pick<PromptTableQuery, 'stage' | 'sort'>): boolean {
  return query.stage !== 'all' || query.sort === 'volume' || query.sort === 'stage';
}

/** Whether a query's rows follow the prompts lost and won over the period. */
export function needsMoves(query: Pick<PromptTableQuery, 'performance'>): boolean {
  return isMoveFilter(query.performance);
}

export interface PromptTablePage {
  /**
   * Read without the volumes and the moves, so the rows didn't wait for them:
   * no Demand, no stage counts, no Lost and Won counts yet. The same page
   * with them follows (_server-table.ts).
   */
  partial?: boolean;
  rows: Prompt[];
  /** The figures of the rows on this page only. */
  visibility: PromptsPageData['visibility'];
  positions: PromptsPageData['positions'];
  volumes: PromptVolume[];
  demand: Record<string, PromptDemandDetail>;
  improving: PromptsPageData['improving'];
  /** Of them, those AI names the brand in only sometimes; null when unread. */
  unsteady?: PromptsPageData['unsteady'];
  /** Rows matching the search and filters, on every page. */
  total: number;
  page: number;
  pageSize: number;
  /** For the title and the Status menu, out of every prompt. */
  statusCounts: Record<PromptStatusFilter, number>;
  performanceCounts: Record<PerformanceFilter, number>;
  /** The platform filter's counts: the prompts tracking each, out of the search and Status. */
  platformCounts?: Record<string, number>;
  /**
   * With `sources`: where each row on this page was added from, and how many
   * prompts each source has, for its filter (countOrigins); null when they
   * can't be read.
   */
  origins?: PromptOrigins | null;
  sourceCounts?: Partial<Record<PromptOriginId, number>> | null;
  stageSummary: Record<StageFilter, StageSummary>;
  tagOptions: string[];
  /** Every prompt's count, as the page's usage line reads `allPrompts.length`. */
  promptCount: number;
  quota: PromptsPageData['quota'];
  volumesDegraded: boolean;
  visibilityDegraded: boolean;
  withoutAnswers?: PromptsPageData['withoutAnswers'];
  tableViews?: PromptsPageData['tableViews'];
}

function pick<T>(all: Record<string, T>, ids: readonly string[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const id of ids) if (id in all) out[id] = all[id];
  return out;
}

export function buildPromptTablePage(
  data: PromptsPageData,
  query: PromptTableQuery,
  now: number,
  /** The prompts lost and won over the period, for Lost and Won; null when unread. */
  moves: PromptMoveSets | null = null,
  /**
   * The platforms the plan includes, for the platform filter's counts;
   * null counts every platform the prompts track.
   */
  includedPlatforms: readonly string[] | null = null,
  /** Every prompt's source, when the query asks for them; null when unread. */
  origins: PromptOrigins | null = null,
): PromptTablePage {
  const prompts = data.promptSets.flatMap((ps) => ps.prompts);
  const volumeById = new Map(data.volumes.map((v) => [v.promptId, v]));
  const demandById = promptDemandDetails(prompts, volumeById);
  const stageOf = (p: Prompt): FunnelStage | null =>
    stageOfIntent(volumeById.get(p.id)?.intent) ?? p.funnelStage ?? null;

  // With a platform picked, only the rows unsteady on it.
  const unsteady = data.unsteady ? unsteadyByPrompt(data.unsteady, query.platform) : null;

  const searched = searchPrompts(
    prompts,
    {
      search: query.search,
      status: query.status,
      work: query.work,
      frequency: query.frequency,
      tags: query.tags,
      tagMatch: query.tagMatch,
      board: query.board,
    },
    (p) => p.workStatus,
    now,
  );
  const onPlatform = platformPrompts(searched, query.platform ?? null);
  const platformed = originPrompts(onPlatform, query.source ?? null, origins);
  const staged = stagePrompts(platformed, query.stage, stageOf);
  const filtered = orderPrompts(
    staged,
    { performance: query.performance, rawSort: query.sort, dir: query.dir },
    {
      visibility: data.visibility,
      positions: data.positions,
      demandOf: (id) => demandById.get(id)?.total ?? null,
      stageOf,
      moves,
      unsteady,
    },
    now,
  );

  // The two menus count for each other, as on the page: the stages out of
  // the performance picked.
  const stageSummary = stageSummaries(
    performancePrompts(platformed, query.performance, data.positions, moves, unsteady),
    stageOf,
    (p) => (data.visibility[p.id] ? (data.visibility[p.id].score ?? 0) : null),
  );

  const lastPage = Math.max(0, Math.ceil(filtered.length / query.pageSize) - 1);
  const page = Math.min(Math.max(0, query.page), lastPage);
  const rows = filtered.slice(page * query.pageSize, (page + 1) * query.pageSize);
  const ids = rows.map((p) => p.id);

  const demand: Record<string, PromptDemandDetail> = {};
  for (const id of ids) {
    const d = demandById.get(id);
    if (d) demand[id] = d;
  }

  return {
    rows,
    visibility: pick(data.visibility, ids),
    positions: pick(data.positions, ids),
    volumes: ids.flatMap((id) => volumeById.get(id) ?? []),
    demand,
    improving: pick(data.improving, ids),
    ...(data.unsteady !== undefined && {
      unsteady: unsteady && pick(Object.fromEntries(unsteady), ids),
    }),
    total: filtered.length,
    page,
    pageSize: query.pageSize,
    statusCounts: countByStatus(prompts, now),
    performanceCounts: countPerformance(staged, data.positions, moves, unsteady),
    platformCounts: Object.fromEntries(
      Object.entries(countPlatforms(searched)).filter(
        ([id]) => !includedPlatforms?.length || includedPlatforms.includes(id),
      ),
    ),
    ...(query.sources
      ? {
          origins: origins && pick(origins, ids),
          sourceCounts: origins && countOrigins(onPlatform, prompts, origins),
        }
      : {}),
    stageSummary,
    tagOptions: tagOptionsOf(prompts),
    promptCount: prompts.length,
    quota: data.quota,
    volumesDegraded: data.volumesDegraded,
    visibilityDegraded: data.visibilityDegraded,
    ...(data.withoutAnswers !== undefined ? { withoutAnswers: data.withoutAnswers } : {}),
    ...(data.tableViews !== undefined ? { tableViews: data.tableViews } : {}),
  };
}

/**
 * What the page needs of every prompt when a large brand's table pages on
 * the server: the counts and the few prompts the banners and cards name,
 * instead of the whole roster (Scale PR 5).
 */
export interface PromptRosterSummary {
  promptCount: number;
  statusCounts: Record<PromptStatusFilter, number>;
  /** The New and Waiting prompts: the usage cards' and the waiting banner's. */
  notable: Prompt[];
  /** The tracked prompt asked most that the brand never shows up in; Chat's. */
  unseen: { id: string; text: string } | null;
  /** The locations the prompts track, most tracked first. */
  locations: string[];
  /** Whether a prompt is asked more than once a day: the Runs column. */
  multipleRuns: boolean;
  /** Whether a prompt is asked weekly (00659): the Frequency column too. */
  weeklyPrompts: boolean;
}

/** At most this many New and Waiting prompts: the banners name a few. */
const NOTABLE_MAX = 500;

export function buildPromptRosterSummary(data: PromptsPageData, now: number): PromptRosterSummary {
  const prompts = data.promptSets.flatMap((ps) => ps.prompts);
  const notable: Prompt[] = [];
  for (const p of prompts) {
    if (notable.length >= NOTABLE_MAX) break;
    const status = promptStatus(p, now);
    if (status === 'new' || status === 'waiting') notable.push(p);
  }
  let unseen: Prompt | null = null;
  for (const p of prompts) {
    const v = data.visibility[p.id];
    if (!v || v.runs === 0 || v.visibleRuns !== 0) continue;
    if (!unseen || v.runs > data.visibility[unseen.id].runs) unseen = p;
  }
  return {
    promptCount: prompts.length,
    statusCounts: countByStatus(prompts, now),
    notable,
    unseen: unseen ? { id: unseen.id, text: unseen.text } : null,
    locations: matrixLocations(prompts),
    multipleRuns: prompts.some((p) => (p.dailyRuns ?? 1) > 1),
    weeklyPrompts: prompts.some((p) => p.trackingFrequency === 'weekly'),
  };
}
