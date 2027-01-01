import type { DemandLevel } from '@/lib/prompt-demand';
import type { PromptDemandDetail } from '@/lib/prompt-demand-level';
import type { PromptOriginId } from '@/lib/prompt-origin';

/**
 * Whether anything says people really ask a prompt. No AI platform tells how
 * often a question is asked, so it is read from what is known: where the
 * prompt came from, and how much its keywords are searched on Google.
 */

/** Monthly Google searches under which a high Demand says little: it ranks a prompt among the brand's own. */
export const MIN_SEARCHES = 100;

/** The sources that start from what people wrote, searched or asked, or from the person's own list. */
const ASKED: ReadonlySet<PromptOriginId> = new Set([
  'gsc',
  'ga',
  'keyword_import',
  'paa',
  'manual',
  'import',
]);

/** A level with its bars, no searches seen, or not analyzed yet. */
export type BasisDemand = { level: DemandLevel; bars: number } | 'none' | 'unmeasured';

export interface PromptBasis {
  /** False: the prompt is a guess. */
  asked: boolean;
  /** `unknown`: not recorded. */
  source: PromptOriginId;
  demand: BasisDemand;
}

/** Each prompt's basis by its id; a prompt deleted since has none. */
export type BasisById = Record<string, PromptBasis>;

export function promptBasis(
  source: PromptOriginId,
  demand: Pick<PromptDemandDetail, 'bars' | 'level' | 'total'> | undefined,
): PromptBasis {
  return {
    asked: ASKED.has(source) || (demand?.level === 'high' && demand.total >= MIN_SEARCHES),
    source,
    demand: !demand
      ? 'unmeasured'
      : demand.total > 0
        ? { level: demand.level, bars: demand.bars }
        : 'none',
  };
}

export const basisOf = ({ promptId }: { promptId: string | null }, bases: BasisById) =>
  promptId ? bases[promptId] : undefined;

/** The level as Tracked Prompts shows it; none without an analysis. */
export const levelOf = (basis: PromptBasis | undefined): DemandLevel | undefined =>
  !basis || basis.demand === 'unmeasured'
    ? undefined
    : basis.demand === 'none'
      ? 'low'
      : basis.demand.level;

/** Those with a basis first; where it isn't known, nothing moves. */
export const askedFirst = (a: { basis?: PromptBasis }, b: { basis?: PromptBasis }) =>
  Number(b.basis?.asked ?? false) - Number(a.basis?.asked ?? false);

/** The basis as Chat and MCP give it. */
export const plainBasis = (basis: PromptBasis | undefined) =>
  basis && {
    asked_for: basis.asked ? ('has a basis' as const) : ('guess' as const),
    source: basis.source === 'unknown' ? 'not recorded' : basis.source,
    google_demand:
      basis.demand === 'unmeasured'
        ? 'not measured yet'
        : basis.demand === 'none'
          ? 'no searches seen'
          : basis.demand.level,
  };

export interface BasisGroup {
  asked: boolean;
  prompts: number;
  /** Percent, each prompt counted once whatever its AI platforms. */
  share: number;
}

/** The results of one stage in two: prompts with a basis, and guesses. None unless there are both. */
export function basisGroups(
  rows: readonly { promptKey: string; promptId: string | null; share: number }[],
  bases: BasisById,
): BasisGroup[] {
  const shares = new Map<string, { asked: boolean; of: number[] }>();
  for (const row of rows) {
    const basis = basisOf(row, bases);
    if (!basis) continue;
    const known = shares.get(row.promptKey);
    if (known) known.of.push(row.share);
    else shares.set(row.promptKey, { asked: basis.asked, of: [row.share] });
  }
  const mean = (all: number[]) => all.reduce((sum, n) => sum + n, 0) / all.length;
  const groups = [true, false].flatMap((asked) => {
    const of = [...shares.values()].filter((one) => one.asked === asked);
    return of.length
      ? [{ asked, prompts: of.length, share: mean(of.map((one) => mean(one.of))) }]
      : [];
  });
  return groups.length === 2 ? groups : [];
}
