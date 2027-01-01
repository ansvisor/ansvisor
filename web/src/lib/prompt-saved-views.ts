import {
  isAllPromptsSortKey,
  type AllPromptsSortKey,
  type SortDir,
} from '@/app/[locale]/(dashboard)/dashboard/prompts/prompt-sort';
import { promptOriginIdOf, type PromptOriginId } from '@/lib/prompt-origin';
import { platformFilterOf } from '@/lib/prompt-platform-filter';
import { STAGE_FILTERS, type StageFilter } from '@/lib/prompt-stage-filter';
import type { PromptStatusFilter } from '@/lib/prompt-status';
import {
  performanceFilterOf,
  type FrequencyFilter,
  type PerformanceFilter,
  type WorkFilter,
} from '@/lib/prompt-table';
import type { ViewFilters } from '@/lib/saved-views';

/** Tracked Prompts' filters, search and sort, as a saved view keeps them (#4238). */
export interface PromptViewState {
  platform: string | null;
  /** A location's code; '' for all. */
  region: string;
  status: PromptStatusFilter;
  performance: PerformanceFilter;
  source: PromptOriginId | null;
  stage: StageFilter;
  /** A competitor's id. */
  rival: string | null;
  tags: string[];
  tagMatch: 'all' | 'any';
  work: WorkFilter;
  frequency: FrequencyFilter;
  search: string;
  /** The column picked; null for the table's own order. */
  sort: { key: AllPromptsSortKey; dir: SortDir } | null;
}

/** How the table opens. */
export const EMPTY_PROMPT_VIEW: PromptViewState = {
  platform: null,
  region: '',
  status: 'tracked',
  performance: 'all',
  source: null,
  stage: 'all',
  rival: null,
  tags: [],
  tagMatch: 'all',
  work: 'all',
  frequency: 'all',
  search: '',
  sort: null,
};

const STATUSES: PromptStatusFilter[] = ['tracked', 'active', 'new', 'paused', 'waiting', 'all'];
const WORK: WorkFilter[] = ['all', 'none', 'todo', 'in_progress', 'done'];
const FREQUENCIES: FrequencyFilter[] = ['all', 'daily', 'weekly'];

/** The table's choices as a view's filters: only the ones made. */
export function promptViewFilters(state: PromptViewState): ViewFilters {
  const search = state.search.trim();
  return {
    ...(state.platform && { platform: state.platform }),
    ...(state.region && { region: state.region }),
    ...(state.status !== 'tracked' && { status: state.status }),
    ...(state.performance !== 'all' && { performance: state.performance }),
    ...(state.source && { source: state.source }),
    ...(state.stage !== 'all' && { stage: state.stage }),
    ...(state.rival && { rival: state.rival }),
    ...(state.tags.length > 0 && { tags: state.tags }),
    // One tag matches the same either way.
    ...(state.tags.length > 1 && state.tagMatch === 'any' && { tagMatch: 'any' }),
    ...(state.work !== 'all' && { work: state.work }),
    ...(state.frequency !== 'all' && { frequency: state.frequency }),
    ...(search && { search }),
    ...(state.sort && { sort: state.sort.key, dir: state.sort.dir }),
  };
}

/** A view's filters as the table's choices; one it no longer knows is left out. */
export function promptViewState(filters: ViewFilters): PromptViewState {
  const text = (key: string) => {
    const value = filters[key];
    return typeof value === 'string' ? value : null;
  };
  const oneOf = <T extends string>(options: readonly T[], key: string, usual: T): T =>
    options.includes(text(key) as T) ? (text(key) as T) : usual;
  const sort = text('sort');
  return {
    platform: platformFilterOf(text('platform')),
    region: text('region') ?? '',
    status: oneOf(STATUSES, 'status', 'tracked'),
    performance: performanceFilterOf(text('performance')),
    source: promptOriginIdOf(text('source')),
    stage: oneOf(STAGE_FILTERS, 'stage', 'all'),
    rival: text('rival'),
    tags: Array.isArray(filters.tags) ? filters.tags : [],
    tagMatch: text('tagMatch') === 'any' ? 'any' : 'all',
    work: oneOf(WORK, 'work', 'all'),
    frequency: oneOf(FREQUENCIES, 'frequency', 'all'),
    search: text('search') ?? '',
    sort: isAllPromptsSortKey(sort)
      ? { key: sort, dir: text('dir') === 'asc' ? 'asc' : 'desc' }
      : null,
  };
}

/** A view every brand has from the start: its own filters, nothing stored. */
export interface ReadyPromptView {
  id: 'missing' | 'buying' | 'late' | 'sometimes';
  picks: Partial<PromptViewState>;
}

/** The ready views, the most useful first, so the Views menu never opens empty. */
export const READY_PROMPT_VIEWS: readonly ReadyPromptView[] = [
  { id: 'missing', picks: { performance: 'missing' } },
  { id: 'buying', picks: { performance: 'missing', stage: 'choose' } },
  { id: 'late', picks: { performance: 'late' } },
  { id: 'sometimes', picks: { performance: 'unsteady' } },
];

export const READY_VIEW_IDS = READY_PROMPT_VIEWS.map((view) => view.id);

/** A ready view as the table's choices: everything else as the table opens. */
export const readyViewState = (view: ReadyPromptView): PromptViewState => ({
  ...EMPTY_PROMPT_VIEW,
  ...view.picks,
});

/** What a view names that the brand no longer has. */
export interface GoneFromView {
  tags: string[];
  region: string | null;
  rival: boolean;
}

/**
 * A view without what the brand no longer has (a tag taken off its last
 * prompt, a location no longer tracked, a competitor removed), and what that
 * was. A list not read yet (null) leaves the view's choice in place.
 */
export function withoutGone(
  state: PromptViewState,
  now: {
    tags: readonly string[] | null;
    regions: readonly string[] | null;
    /** Whether the view's competitor can still be picked. */
    rival: boolean;
  },
): { state: PromptViewState; gone: GoneFromView | null } {
  const tags = now.tags ? state.tags.filter((tag) => !now.tags!.includes(tag)) : [];
  const region =
    state.region && now.regions && !now.regions.includes(state.region) ? state.region : null;
  const rival = state.rival !== null && !now.rival;
  if (tags.length === 0 && region === null && !rival) return { state, gone: null };
  return {
    state: {
      ...state,
      tags: state.tags.filter((tag) => !tags.includes(tag)),
      ...(region !== null && { region: '' }),
      ...(rival && { rival: null }),
    },
    gone: { tags, region, rival },
  };
}
