import { orderPlatforms } from '@/lib/rivals-table';
import { LOW_SAMPLE_ANSWERS } from '@/lib/insights-summary';
import { resolveProvider } from '@/lib/resolve-provider';

/**
 * Chosen first (#3835): of all AI answers to the brand's Choose (BOFU)
 * prompts, the share that names a brand before any other tracked one. Named
 * first (firstPlaceRate, lib/insights-kpis.ts) counts the same firsts but
 * divides by the answers that already place the brand; this divides by every
 * answer, so one that leaves the brand out lowers it. Counted from stored
 * answers (insights_chosen_first_daily, 00708). Plain helpers, kept out of
 * the 'use server' module that reads it.
 */

/** What the read takes: whole UTC days (absent = open) and the page's other filters. */
export interface ChosenFirstArgs {
  dayFrom?: string;
  dayTo?: string;
  /** One model, or a provider's models separated by commas. */
  model?: string;
  region?: string;
  topicId?: string;
}

/** The answers of one AI platform, and how many name each brand first. */
export interface ChosenFirstPlatform {
  name: string;
  answers: number;
  brand: number;
  /** By competitor id; one that is never first is absent. */
  rivals: Record<string, number>;
}

/** A Choose prompt whose answers name one competitor first more often than the brand. */
export interface RivalFirstPrompt {
  promptId: string;
  text: string;
  competitorId: string;
  answers: number;
  /** Answers naming the competitor first, and the brand first. */
  rival: number;
  brand: number;
  /** The platforms where that competitor is first more often than the brand. */
  platforms: string[];
}

export interface ChosenFirst {
  /** Active Choose prompts, answered or not. */
  tracked: number;
  /** Choose prompts with an answer in the window. */
  prompts: number;
  answers: number;
  /** Answers that put none of the brands first. */
  none: number;
  /** In the Overview's order: ChatGPT, Gemini, Google AI Overviews, then by name. */
  platforms: ChosenFirstPlatform[];
  /** Every prompt where a competitor is first more often; `behind` holds the widest gaps. */
  behindTotal: number;
  behind: RivalFirstPrompt[];
}

const num = (v: unknown): number => Number(v ?? 0) || 0;
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
const providerOf = (row: Record<string, unknown>): string =>
  resolveProvider(row.model_used as string | null, row.platform as string | null);

/**
 * The RPC's payload with its engines folded into platforms. Null when it
 * can't be used: no access, or rollup days not rewritten since 00587.
 */
export function parseChosenFirst(raw: unknown): ChosenFirst | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || r.complete !== true) return null;

  const platforms = new Map<string, ChosenFirstPlatform>();
  for (const row of list(r.engines)) {
    const name = providerOf(row);
    const p = platforms.get(name) ?? { name, answers: 0, brand: 0, rivals: {} };
    p.answers += num(row.answers);
    p.brand += num(row.brand);
    platforms.set(name, p);
  }
  for (const row of list(r.rivals)) {
    const p = platforms.get(providerOf(row));
    const id = String(row.competitor_id);
    if (p) p.rivals[id] = (p.rivals[id] ?? 0) + num(row.firsts);
  }

  const answers = num(r.answers);
  return {
    tracked: num(r.tracked),
    prompts: num(r.prompts),
    answers,
    none: Math.max(0, answers - num(r.placed)),
    platforms: orderPlatforms([...platforms.keys()]).map((name) => platforms.get(name)!),
    behindTotal: num(r.behind_total),
    behind: list(r.behind).map((row) => {
      const lead = new Map<string, number>();
      for (const e of list(row.engines)) {
        const name = providerOf(e);
        lead.set(name, (lead.get(name) ?? 0) + num(e.rival) - num(e.brand));
      }
      return {
        promptId: String(row.prompt_id),
        text: String(row.text ?? ''),
        competitorId: String(row.competitor_id),
        answers: num(row.answers),
        rival: num(row.rival),
        brand: num(row.brand),
        platforms: orderPlatforms([...lead].filter(([, by]) => by > 0).map(([name]) => name)),
      };
    }),
  };
}

/** % of the answers naming a brand first, one decimal; null under 20 answers (Low sample). */
export function chosenFirstRate(firsts: number, answers: number): number | null {
  return answers < LOW_SAMPLE_ANSWERS ? null : Math.round((firsts / answers) * 1000) / 10;
}

/** A brand's answers named first over every platform; `null` for the brand itself. */
export function chosenFirstCount(data: ChosenFirst, competitorId: string | null): number {
  return data.platforms.reduce(
    (sum, p) => sum + (competitorId === null ? p.brand : (p.rivals[competitorId] ?? 0)),
    0,
  );
}

export interface ChosenFirstRow {
  name: string;
  isOwnBrand: boolean;
  competitorId?: string;
  all: number | null;
  /** Per platform, in the data's order; null on one under 20 answers. */
  cells: (number | null)[];
}

/** A row per tracked brand, the most often first on top; a tie puts the brand itself first. */
export function chosenFirstRows(
  data: ChosenFirst,
  brands: readonly { name: string; isOwnBrand: boolean; competitorId?: string }[],
): ChosenFirstRow[] {
  return brands
    .map((b) => {
      const id = b.isOwnBrand ? null : (b.competitorId ?? '');
      const firsts = chosenFirstCount(data, id);
      return {
        firsts,
        row: {
          name: b.name,
          isOwnBrand: b.isOwnBrand,
          competitorId: b.competitorId,
          all: chosenFirstRate(firsts, data.answers),
          cells: data.platforms.map((p) =>
            chosenFirstRate(id === null ? p.brand : (p.rivals[id] ?? 0), p.answers),
          ),
        },
      };
    })
    .sort((a, b) => b.firsts - a.firsts || Number(b.row.isOwnBrand) - Number(a.row.isOwnBrand))
    .map(({ row }) => row);
}
