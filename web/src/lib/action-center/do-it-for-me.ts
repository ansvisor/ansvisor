import type { ActionCategory } from './registry';

/**
 * Do it for me on an Action Center action (growth plan item 18): the
 * ready-made agent (agents/catalog.ts) that fits the action's type. A kind
 * named here first, then its category: each category's agent is the one
 * whose own trigger is that category's Signals (Citation Win-back on
 * Recover, Competitor Watch on Compete, Content Freshness on Protect).
 * Growth and the rest of Fix have no agent made for them: those actions keep
 * Run agent's picker. Pure: the drawer reads it to show the button, the
 * server to pick the agent (lib/chat/agent-do-it.ts).
 */

/** Kinds whose own agent isn't their category's. */
export const DO_IT_KIND_PRESETS: Readonly<Record<string, string>> = {
  // Fan-outs the brand is missing from: the Fan-out Gap Filler's work.
  capture_fanout_opportunities: 'fanout-gap-filler',
  // Dates, numbers and examples gone stale: Content Freshness's /refresh.
  fix_outdated_content: 'content-freshness',
  // AI bots kept out by robots.txt, a CDN or a firewall: the Crawler & Technical Fixer.
  fix_crawler_access: 'technical-fixer',
};

/** Each category's agent: the preset that a Signal of that category triggers. */
export const DO_IT_CATEGORY_PRESETS: Readonly<Partial<Record<ActionCategory, string>>> = {
  recover: 'citation-winback',
  compete: 'competitor-watch',
  protect: 'content-freshness',
};

/** The ready-made agent for an action, by its preset id; null when none fits it. */
export function doItPresetId(action: { kind: string; category: ActionCategory }): string | null {
  if (Object.hasOwn(DO_IT_KIND_PRESETS, action.kind)) return DO_IT_KIND_PRESETS[action.kind];
  return Object.hasOwn(DO_IT_CATEGORY_PRESETS, action.category)
    ? (DO_IT_CATEGORY_PRESETS[action.category] ?? null)
    : null;
}
