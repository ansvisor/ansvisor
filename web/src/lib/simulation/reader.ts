import type { KeyFailureClass } from '@/lib/agent/key-errors';
import type { AiProvider } from '@/lib/agent/providers';
import type { SimulationPersona, SimulationPrompt } from '@/lib/simulation/setup';

/**
 * Who reads the simulations of a workspace (server lib/simulation/reader.js):
 * Ansvisor's model, or on Enterprise one it picks, on its own AI key.
 */

export interface ReaderModel {
  id: string;
  label: string;
  strength: 'cheaper' | 'careful';
}

/** A provider's saved key, never the key itself. */
export interface ReaderKey {
  provider: AiProvider;
  last4: string | null;
  /** Chat runs on it too. */
  chat: boolean;
  checkedAt: string | null;
  failure: KeyFailureClass | null;
  endpoint?: string | null;
  deployment?: string | null;
}

export interface SimulationReader {
  own: boolean;
  provider: AiProvider | null;
  model: string | null;
  /** Azure's name for the model. */
  deployment: string | null;
  /** This and the other amounts are the Admins' to see; null for a manager. */
  monthlyUsd: number | null;
  spentUsd: number | null;
  canChange: boolean;
  keys: ReaderKey[];
  models: Record<AiProvider, ReaderModel[]>;
  /** The brand's last run on this model; null before its first. */
  last: {
    runId: string;
    /** The one prompt a recent try had: counted already when the rest runs. */
    unit: string | null;
    answers: number;
    tokens: number;
    usd: number | null;
  } | null;
  /** What its runs say one answer, one result and one topic's new personas cost. */
  measured: { perAnswerUsd: number; perResultUsd: number; perTopicUsd: number } | null;
  /**
   * The answers it has yet to read, by prompt and platform, of the prompts it
   * has read any of: one read before costs nothing again. Null for a manager.
   */
  toRead: Record<string, Record<string, number>> | null;
}

export interface ReaderChoice {
  own: boolean;
  provider: AiProvider;
  model: string;
  deployment: string | null;
  monthlyUsd: number;
}

/** The limits to pick from, in dollars a month. */
export const MONTHLY_LIMITS = [10, 50, 100, 250];
export const DEFAULT_LIMIT = 50;
/** How far an estimate may be off either way: answers differ in length. */
const OFF_BY = 0.2;

export const keyOf = (reader: SimulationReader, provider = reader.provider) =>
  reader.keys.find((key) => key.provider === provider) ?? null;

/** Whether a simulation can't run on the chosen key. */
export const isBroken = (reader: SimulationReader) => {
  const key = keyOf(reader);
  return reader.own && (!key || key.failure !== null);
};

/** What a start does with an own key: a try of one prompt, or the rest of one. */
export function startOf(reader: SimulationReader | null | undefined, picked: ReadonlySet<string>) {
  if (!reader?.own) return { kind: 'all', count: picked.size } as const;
  if (!reader.last && picked.size > 1) return { kind: 'try', count: 1 } as const;
  const unit = reader.last?.unit;
  return unit && picked.size > 1 && picked.has(unit)
    ? ({ kind: 'rest', count: picked.size - 1 } as const)
    : ({ kind: 'all', count: picked.size } as const);
}

/** The prompt to try: the picked one with answers from the most platforms picked. */
export function promptToTry(picked: readonly SimulationPrompt[], platforms: readonly string[]) {
  const answers = (p: SimulationPrompt) => platforms.filter((id) => p.standing[id]).length;
  return picked.reduce<SimulationPrompt | null>(
    (best, p) => (!best || answers(p) > answers(best) ? p : best),
    null,
  );
}

/**
 * What the prompts picked would cost on the key, from what its runs used: the
 * answers it hasn't read of each prompt on each platform, and new personas for
 * each topic without any. Nothing (0 to 0) when it has read them all. Null
 * before a try.
 */
export function estimateOf(
  { measured, toRead }: SimulationReader,
  picked: readonly SimulationPrompt[],
  platforms: readonly string[],
  personas: readonly SimulationPersona[],
): { from: number; to: number } | null {
  if (!toRead) return null;
  let [results, answers, asked] = [0, 0, 0];
  for (const { id, standing } of picked)
    for (const platform of platforms) {
      if (!standing[platform]) continue;
      asked += 1;
      const left = toRead[id]?.[platform];
      if (left === undefined) results += 1;
      else answers += left;
    }
  if (!asked) return null;
  const had = new Set(personas.map((p) => p.topic?.id ?? null));
  const topics = new Set<string | null>([null, ...picked.map((p) => p.topic?.id ?? null)]);
  const missing = [...topics].filter((id) => !had.has(id)).length;
  if (!results && !answers && !missing) return { from: 0, to: 0 };
  if (!measured) return null;
  const usd =
    results * measured.perResultUsd +
    answers * measured.perAnswerUsd +
    missing * measured.perTopicUsd;
  return { from: usd * (1 - OFF_BY), to: usd * (1 + OFF_BY) };
}

/** Whether that may go past what is left of the month's limit. */
export const mayPass = ({ monthlyUsd, spentUsd }: SimulationReader, to: number) =>
  monthlyUsd !== null && to > monthlyUsd - (spentUsd ?? 0);

/** What a key's test asks of the provider: OpenRouter needs a model's name there. */
export const testModel = (provider: AiProvider, model: string) =>
  provider === 'openrouter'
    ? model.replace(/^(anthropic\/.+)-(\d+)-(\d+)$/, '$1-$2.$3')
    : undefined;
