import { isSiteType, type SiteType } from '@/lib/content/page-types';
import type { AgentPreset } from './catalog';

/**
 * Agent Center › Ready to use's "Start here" row: three ready-to-use agents
 * to begin with, by the brand on screen's site type (brands.site_type,
 * guessed while it isn't set). Each starts with no connection to make,
 * so a first run can go at once: a site-type pack's own agent where one is
 * ready, then the core agents that suit that kind of site. Static: the rest
 * of the list, with its own order, stays below.
 */
export const START_HERE: Record<SiteType, readonly [string, string, string]> = {
  ecommerce: ['product-answer-pages', 'seasonal-prompt-planner', 'competitor-watch'],
  b2b: ['alternatives-comparison-pages', 'integration-questions', 'competitor-watch'],
  b2c: ['social-proof-pages', 'brand-facts-guardian', 'citation-winback'],
  app: ['feature-question-coverage', 'competitor-watch', 'citation-winback'],
};

/**
 * The row's agents for a site type, in START_HERE's order: only ready ones
 * the list offers (`presets`), so an agent this install leaves out is left
 * out here too. None without a site type.
 */
export function startHerePresets(
  siteType: string | null | undefined,
  presets: readonly AgentPreset[],
): AgentPreset[] {
  if (!isSiteType(siteType)) return [];
  return START_HERE[siteType].flatMap((id) => {
    const preset = presets.find((p) => p.id === id && p.status === 'ready');
    return preset ? [preset] : [];
  });
}
