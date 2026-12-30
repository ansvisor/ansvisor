/**
 * Prompts AI names the brand in only sometimes (unsteady_prompts, 00803): on
 * a platform, in 20-80% of the last 30 days' answers, and not settled since,
 * in under 70% of the last 7 days'. The database holds the rule.
 */

/** One platform's answers, and those naming the brand. */
export interface UnsteadyPlatform {
  platform: string;
  answers: number;
  named: number;
  answers7: number;
  named7: number;
}

/** The platforms each prompt is unsteady on, by prompt id. */
export type UnsteadyPrompts = Record<string, UnsteadyPlatform[]>;

const count = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** unsteady_prompts' answer by prompt; null when there is none to read. */
export function parseUnsteadyPrompts(raw: unknown): UnsteadyPrompts | null {
  if (!Array.isArray(raw)) return null;
  const out: UnsteadyPrompts = {};
  for (const cell of raw) {
    if (!cell || typeof cell !== 'object') continue;
    const c = cell as Record<string, unknown>;
    if (typeof c.prompt_id !== 'string' || typeof c.platform !== 'string') continue;
    (out[c.prompt_id] ??= []).push({
      platform: c.platform,
      answers: count(c.answers),
      named: count(c.named),
      answers7: count(c.answers_7),
      named7: count(c.named_7),
    });
  }
  return out;
}

/** The prompts with their platforms; with a platform picked, only those unsteady on it. */
export function unsteadyByPrompt(
  prompts: UnsteadyPrompts,
  platform: string | null = null,
): Map<string, UnsteadyPlatform[]> {
  const out = new Map<string, UnsteadyPlatform[]>();
  for (const [id, all] of Object.entries(prompts)) {
    const on = platform ? all.filter((p) => p.platform === platform) : all;
    if (on.length > 0) out.set(id, on);
  }
  return out;
}

/** How often the brand is named on these platforms, as shares: the last 7 days and all 30. */
export function unsteadyShares(on: readonly UnsteadyPlatform[]): { week: number; month: number } {
  const sum = (key: 'answers' | 'named' | 'answers7' | 'named7') =>
    on.reduce((n, p) => n + p[key], 0);
  const share = (named: number, answers: number) => (answers > 0 ? named / answers : 0);
  return {
    week: share(sum('named7'), sum('answers7')),
    month: share(sum('named'), sum('answers')),
  };
}
