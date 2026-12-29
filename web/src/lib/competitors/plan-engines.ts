/**
 * The engines a workspace's plan tracks, for the Competitors page's Platform
 * Breakdown (UX audit CP-04): the engines the plan reads, each once, with or
 * without answers in the period; engines outside it (Claude on Growth, an
 * engine from an older plan) left out and named on one line.
 */

import {
  getAIProviderDisplayName,
  resolveAIProvider,
  type AIProviderKey,
} from '@/components/ai-provider-avatar';
import { ALL_MODELS, ALL_SCRAPERS } from '@/config/prompt-options';
import type { HeadToHeadPlatformRow } from '@/lib/head-to-head';

/** ChatGPT Shopping feeds Product Visibility; it isn't an engine of its own here. */
const NOT_AN_ENGINE = new Set(['chatgpt-shopping']);

/**
 * The engines the plan reads, by provider. `scrapers` and `models` are the
 * plan's allowed ids, null for all of them. Self-hosted, the page passes no
 * plan at all (breakdownForPlan with null).
 */
export function planEngineKeys(
  scrapers: readonly string[] | null | undefined,
  models: readonly string[] | null | undefined,
): Set<AIProviderKey> {
  const keys = new Set<AIProviderKey>();
  for (const scraper of ALL_SCRAPERS) {
    if (NOT_AN_ENGINE.has(scraper.id)) continue;
    if (!scrapers || scrapers.includes(scraper.id)) keys.add(resolveAIProvider('', scraper.id));
  }
  for (const model of ALL_MODELS) {
    if (!models || models.includes(model.id)) keys.add(resolveAIProvider(model.id));
  }
  return keys;
}

/** The engines of platforms, by provider: the ones the brand's active prompts are asked on. */
export function trackedEngineKeys(platforms: readonly string[]): Set<AIProviderKey> {
  return new Set(
    platforms.filter((id) => !NOT_AN_ENGINE.has(id)).map((id) => resolveAIProvider('', id)),
  );
}

/** A breakdown row; `noAnswers` for an engine the brand tracks with none in the period. */
export interface PlanBreakdownRow extends HeadToHeadPlatformRow {
  provider: AIProviderKey;
  noAnswers?: boolean;
}

/**
 * The plan's engines in the breakdown, by name: those with answers, then
 * those the brand tracks (`tracked`) without any yet; and the names of
 * engines left out, not in the plan. An engine no prompt is asked on isn't
 * listed until one is; with `tracked` unknown (null), only those with answers
 * are. With no plan (null) every row with answers stays.
 */
export function breakdownForPlan(
  rows: readonly HeadToHeadPlatformRow[],
  plan: ReadonlySet<AIProviderKey> | null,
  tracked: ReadonlySet<AIProviderKey> | null,
): { rows: PlanBreakdownRow[]; notInPlan: string[] } {
  const withKey = rows.map((row) => ({ ...row, provider: resolveAIProvider('', row.platform) }));
  const kept = plan ? withKey.filter((row) => plan.has(row.provider)) : withKey;
  const seen = new Set(kept.map((row) => row.provider));
  const empty: PlanBreakdownRow[] = [...(tracked ?? [])]
    .filter((key) => !seen.has(key) && (!plan || plan.has(key)))
    .map((provider) => ({
      platform: getAIProviderDisplayName(provider),
      provider,
      brandScore: 0,
      competitorScore: 0,
      diff: 0,
      noAnswers: true,
    }))
    .sort((a, b) => a.platform.localeCompare(b.platform));
  const notInPlan = [
    ...new Set(withKey.filter((row) => plan && !plan.has(row.provider)).map((row) => row.platform)),
  ].sort((a, b) => a.localeCompare(b));
  return { rows: [...kept, ...empty], notInPlan };
}
