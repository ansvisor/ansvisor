/**
 * Which goal Ansvisor recommends to a brand (owner 2026-12-04): the option
 * whose questions carry the biggest share of the AI searches behind the
 * brand's active prompts, read from each prompt's intent (prompt_volumes,
 * as the server's play chooser reads them). Data picks it, never the site
 * type alone, and no AI call: too few prompts with an intent and the
 * type's first option is the pick, said as such.
 */

import type { SiteType } from '@/lib/content/page-types';
import { playbookFor } from './definitions';

/** The intents prompt_volumes keeps (server/src/lib/intent-extraction.js). */
export type PromptIntent =
  | 'comparison'
  | 'vs-review'
  | 'best-top'
  | 'recommendation'
  | 'how-to'
  | 'what-is'
  | 'problem-solving';

const COMPARE = ['comparison', 'vs-review'] as const;
const CHOOSE = ['best-top', 'recommendation'] as const;
const LEARN = ['how-to', 'what-is', 'problem-solving'] as const;

/** The questions each option answers, by their intents. */
export const OPTION_INTENTS: Record<string, readonly PromptIntent[]> = {
  shelf: CHOOSE,
  category: LEARN,
  rival: COMPARE,
  compare: COMPARE,
  lists: CHOOSE,
  demand: LEARN,
  recommend: CHOOSE,
  trust: ['vs-review'],
  consumer_rival: ['comparison'],
  best: CHOOSE,
  features: LEARN,
  alt: COMPARE,
};

/** Prompts with an intent needed before the data picks: fewer and the type's first option is the pick. */
export const MIN_PROMPTS_WITH_INTENT = 5;

/** A prompt's demand: its intent and its estimated AI searches. */
export interface PromptDemand {
  intent: string | null;
  volume: number | null;
}

export interface PlaybookRecommendation {
  option: string;
  /** The option's share of the prompts' AI searches, 0–1; null when the data didn't pick it. */
  share: number | null;
}

/** The option to recommend for a brand of `type`, from its prompts' demand. */
export function recommendOption(
  type: SiteType,
  prompts: readonly PromptDemand[],
): PlaybookRecommendation {
  const { options } = playbookFor(type);
  const fallback = { option: options[0].key, share: null };
  const known = prompts.filter((p) => p.intent);
  if (known.length < MIN_PROMPTS_WITH_INTENT) return fallback;

  // A prompt with no volume read yet counts one search, as the play chooser counts it.
  const weight = (p: PromptDemand) => (p.volume && p.volume > 0 ? p.volume : 1);
  const total = known.reduce((sum, p) => sum + weight(p), 0);
  let best: PlaybookRecommendation = fallback;
  for (const o of options) {
    const intents = OPTION_INTENTS[o.key] ?? [];
    const volume = known
      .filter((p) => intents.includes(p.intent as PromptIntent))
      .reduce((sum, p) => sum + weight(p), 0);
    const share = volume / total;
    // Ties keep the earlier option, the type's order.
    if (share > 0 && share > (best.share ?? 0)) best = { option: o.key, share };
  }
  return best;
}
