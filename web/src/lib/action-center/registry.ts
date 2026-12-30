/**
 * The action registry — what this build knows how to present.
 *
 * Same division of labor as signals, with one asymmetry worth naming: the
 * server's definition registry (server/src/lib/action-center/definitions) is
 * the source of truth for which actions EXIST, and it is meant to grow
 * without this file following. So the list below is not a contract — it is
 * the set of kinds we have written copy and an icon for. Anything the server
 * raises that is not here still reaches the user, presented from its
 * category and its id; see lib/action-center/display.ts.
 *
 * Dropping a kind from this list therefore degrades an action; it never
 * hides one.
 */

export type ActionCategory = 'growth' | 'protect' | 'recover' | 'fix' | 'compete';

export type ActionImpact = 'high' | 'medium' | 'low';

/** Was the work done? Execution only — see ActionOutcome for whether it helped. */
export type ActionStatus = 'new' | 'in_progress' | 'on_hold' | 'completed' | 'dismissed';

/**
 * Did the work help?
 *
 * Kept apart from ActionStatus on purpose: an action is completed by someone
 * finishing it, and measured afterwards by something re-reading its metrics.
 * `no_improvement` used to live in the status column, which made the two
 * questions unanswerable for an action that was completed but never measured
 * — today, every one of them.
 */
export type ActionOutcome =
  | 'pending_measurement'
  | 'improved'
  // One metric up and another down, or a fix's pages only partly passing (learning A4).
  | 'mixed'
  | 'no_meaningful_change'
  | 'declined'
  | 'not_measurable';

/** A kind this build has copy for — the V1 library's sixty-two definitions, plus
 *  the kinds a person sends from another page, and the ones raised by a check
 *  of their own (the catalog's, Business Hub's). */
export type ActionKind =
  | 'capture_ai_traffic'
  | 'convert_mentions'
  | 'expand_prompt_visibility'
  | 'capture_high_demand_prompts'
  | 'expand_topic_visibility'
  | 'steady_topic_visibility'
  | 'capture_fanout_opportunities'
  | 'increase_authority_citations'
  | 'expand_platform_visibility'
  | 'expand_country_visibility'
  | 'strengthen_emerging_content'
  | 'convert_search_demand'
  | 'scale_ai_landing_pages'
  | 'create_content_for_demand'
  | 'create_content_for_topics'
  | 'optimize_content_for_ai'
  | 'earn_third_party_presence'
  | 'earn_third_party_citations'
  // Links from pages AI sends readers to, to pages that convert (G20, AC plan P-10).
  | 'bridge_links'
  // An online store's product pages AI asks about, in groups of 3, 5 or 10 (G21, AC plan P-6).
  | 'product_pages_optimize'
  | 'protect_visibility'
  | 'protect_valuable_citations'
  | 'strengthen_second_page'
  | 'protect_ai_traffic_pages'
  | 'defend_competitor_gains'
  | 'protect_topic_leadership'
  | 'protect_high_performing_content'
  | 'protect_platform_visibility'
  | 'protect_organic_on_ai_pages'
  | 'protect_search_and_ai_assets'
  | 'protect_converting_ai_pages'
  | 'recover_visibility'
  | 'recover_lost_citations'
  | 'recover_ai_traffic'
  | 'recover_lost_mentions'
  | 'recover_topic_visibility'
  | 'recover_platform_visibility'
  | 'recover_after_competitor_gains'
  | 'recover_cited_pages'
  | 'recover_high_value_prompts'
  | 'recover_search_performance'
  | 'recover_traffic_after_visibility_loss'
  | 'fix_low_scores'
  | 'fix_crawler_access'
  | 'fix_structured_data'
  // Canonical tags missing or pointing where they shouldn't (F14, AC plan P-11).
  | 'fix_canonical_tags'
  // Google ads on prompts AI already picks the brand for (F15, Ads Phase 1 P4).
  // Sold-out products AI recommends (F17, #4233).
  | 'link_sold_out_products'
  | 'review_paid_overlap'
  // Products AI shows at another price than the catalog's (F16, #4232).
  | 'fix_answer_prices'
  | 'fix_content_gaps'
  | 'fix_outdated_content'
  | 'fix_entity_signals'
  | 'fix_broken_citation_targets'
  | 'fix_underperforming_ai_landing_pages'
  | 'fix_internal_connectivity'
  | 'fix_prompt_content_coverage'
  | 'improve_low_ctr_pages'
  | 'align_search_and_ai_content'
  | 'close_competitor_gap'
  | 'close_citation_gap'
  | 'capture_competitor_cited_sources'
  | 'close_topic_coverage_gap'
  | 'compete_on_high_value_prompts'
  | 'capture_competitor_fanouts'
  | 'respond_to_competitor_momentum'
  | 'earn_competitor_source_presence'
  | 'create_content_for_competitor_gaps'
  // Sent by a person from a content opportunity, not raised by a definition.
  | 'content_opportunity'
  // Sent by a person from the Prompts Positions panel's Improve tab (PROMPT-004).
  | 'prompt_improve'
  // Sent by a person from Insights' Topics vs competitors (VIS-010).
  | 'topic_competitor_gap'
  // Sent by a person from an Insights Opportunities topic (VIS-011).
  | 'topic_opportunity'
  // Sent by a person from answers on the Mentions tab (MS-08).
  | 'mention_review'
  // Sent by a person from AI Traffic's Pages section (AT-006).
  | 'traffic_pages'
  // Sent by a person from a Site Audit report (learning D2).
  | 'audit_page'
  // Sent by a person from the Content Editor's Start, as Team (CE-015).
  | 'content_draft'
  // Sent by a person from Product Visibility: a product, or a catalog category (ECOM-013).
  | 'shopping_product'
  | 'shopping_category'
  // Raised by the catalog check for a live page linking products that no
  // longer sell (shopping path, part 7), and closed by it once fixed.
  | 'shopping_links'
  // Sent by a person from AI Traffic's Where AI bots get stuck (#3834), and
  // closed once a bot of the same type reads the page.
  | 'bot_errors'
  // Sent by a person from Chat: a finding and its tasks, as approved (CHAT-09 §E).
  | 'chat_finding'
  // Raised once per brand by the nightly pass: set up its ChatGPT Business
  // Hub profile (BUSINESS_HUB_ENABLED).
  | 'business_hub_setup'
  // Raised each week a brand's Business Hub numbers are 7 days old, and
  // closed when they are entered.
  | 'business_hub_numbers';

export type TaskStatus =
  | 'todo'
  | 'in_progress'
  | 'waiting_approval'
  | 'completed'
  | 'skipped'
  | 'failed';

export const ACTION_CATEGORIES: readonly ActionCategory[] = [
  'growth',
  'protect',
  'recover',
  'fix',
  'compete',
];

export const ACTION_STATUSES: readonly ActionStatus[] = [
  'new',
  'in_progress',
  'on_hold',
  'completed',
  'dismissed',
];

/** Statuses of an action still to be worked on. */
export const OPEN_ACTION_STATUSES: readonly ActionStatus[] = ['new', 'in_progress', 'on_hold'];

/** Whether an action is still to be worked on: new, in progress or on hold. */
export const isOpenAction = (status: ActionStatus): boolean =>
  OPEN_ACTION_STATUSES.includes(status);

/**
 * "Open actions", the one count Today's Actions step and the Actions list's
 * All pill show (AC-01): new, in progress and on hold, whoever they're
 * assigned to. With it, the on-hold ones and the person's own, for the line
 * under the count ("2 on hold · 5 yours").
 */
export interface OpenActionCounts {
  open: number;
  onHold: number;
  /** Assigned to the person. */
  mine: number;
}

export function countOpenActions(
  actions: readonly { status: ActionStatus; assigneeId: string | null }[],
  userId: string | null,
): OpenActionCounts {
  const counts: OpenActionCounts = { open: 0, onHold: 0, mine: 0 };
  for (const action of actions) {
    if (!isOpenAction(action.status)) continue;
    counts.open += 1;
    if (action.status === 'on_hold') counts.onHold += 1;
    if (userId && action.assigneeId === userId) counts.mine += 1;
  }
  return counts;
}

export const ACTION_OUTCOMES: readonly ActionOutcome[] = [
  'pending_measurement',
  'improved',
  'mixed',
  'no_meaningful_change',
  'declined',
  'not_measurable',
];

/**
 * Why an action was dismissed, as the person says it (00366, learning A5):
 * it doesn't matter to the brand, the work is already done, the data behind
 * it is wrong, or not now.
 */
export const ACTION_DISMISS_REASONS = [
  'not_relevant',
  'already_done',
  'wrong_data',
  'not_now',
] as const;
export type ActionDismissReason = (typeof ACTION_DISMISS_REASONS)[number];

/**
 * The reasons only the nightly pass gives, for an action nobody touched:
 * `replaced`, a new one of its kind took its place after it went stale
 * (00563); `signals_resolved`, every signal behind it resolved (00754). Never
 * offered to a person.
 */
export const PASS_CLOSED_REASONS = ['replaced', 'signals_resolved'] as const;
export type PassClosedReason = (typeof PASS_CLOSED_REASONS)[number];

/** Why a dismissed action closed, as History says it: a person's reason, or the nightly pass's. */
export type ActionClosedReason = ActionDismissReason | PassClosedReason;

/** Whether the nightly pass closed it, rather than a person. */
export function isPassClosedReason(value: unknown): value is PassClosedReason {
  return (PASS_CLOSED_REASONS as readonly unknown[]).includes(value);
}

/** A stored dismiss reason as History reads it: a person's, or the pass's; null otherwise. */
export function closedReasonOf(value: unknown): ActionClosedReason | null {
  return isPassClosedReason(value) ? value : dismissReasonOf(value);
}

/** A stored dismiss reason, if it is one of ACTION_DISMISS_REASONS; null otherwise. */
export function dismissReasonOf(value: unknown): ActionDismissReason | null {
  return (ACTION_DISMISS_REASONS as readonly unknown[]).includes(value)
    ? (value as ActionDismissReason)
    : null;
}

/**
 * The error a database without 00366 gives for naming dismiss_reason:
 * PGRST204 from PostgREST's schema cache on a write, 42703 from Postgres.
 * Only that one, so a missing column of any other name still fails.
 */
export function missingDismissReason(
  error: { code?: string; message?: string } | null | undefined,
): boolean {
  return (
    (error?.code === 'PGRST204' || error?.code === '42703') &&
    (error.message ?? '').includes('dismiss_reason')
  );
}

/** An action whose cycle is over: it is history, and its kind's slot is free. */
export const CLOSED_ACTION_STATUSES: readonly ActionStatus[] = ['completed', 'dismissed'];

export const TASK_STATUSES: readonly TaskStatus[] = [
  'todo',
  'in_progress',
  'waiting_approval',
  'completed',
  'skipped',
  'failed',
];

/** Statuses that leave the progress denominator — the work is not outstanding. */
export const UNCOUNTED_TASK_STATUSES: readonly TaskStatus[] = ['skipped', 'failed'];

/**
 * An action's task progress, as the list's "n/m tasks" and the drawer's
 * Tasks tab show it. Skipped and failed tasks leave the denominator: neither
 * is outstanding work, so neither should hold an action below 100% for good.
 */
export function taskProgress(statuses: readonly string[]): { total: number; completed: number } {
  const counted = statuses.filter(
    (status) => !(UNCOUNTED_TASK_STATUSES as readonly string[]).includes(status),
  );
  return {
    total: counted.length,
    completed: counted.filter((status) => status === 'completed').length,
  };
}

export const ACTION_KINDS: readonly ActionKind[] = [
  'capture_ai_traffic',
  'convert_mentions',
  'expand_prompt_visibility',
  'capture_high_demand_prompts',
  'expand_topic_visibility',
  'steady_topic_visibility',
  'capture_fanout_opportunities',
  'increase_authority_citations',
  'expand_platform_visibility',
  'expand_country_visibility',
  'strengthen_emerging_content',
  'convert_search_demand',
  'scale_ai_landing_pages',
  'create_content_for_demand',
  'create_content_for_topics',
  'optimize_content_for_ai',
  'earn_third_party_presence',
  'earn_third_party_citations',
  'bridge_links',
  'product_pages_optimize',
  'protect_visibility',
  'protect_valuable_citations',
  'strengthen_second_page',
  'protect_ai_traffic_pages',
  'defend_competitor_gains',
  'protect_topic_leadership',
  'protect_high_performing_content',
  'protect_platform_visibility',
  'protect_organic_on_ai_pages',
  'protect_search_and_ai_assets',
  'protect_converting_ai_pages',
  'recover_visibility',
  'recover_lost_citations',
  'recover_ai_traffic',
  'recover_lost_mentions',
  'recover_topic_visibility',
  'recover_platform_visibility',
  'recover_after_competitor_gains',
  'recover_cited_pages',
  'recover_high_value_prompts',
  'recover_search_performance',
  'recover_traffic_after_visibility_loss',
  'fix_low_scores',
  'fix_crawler_access',
  'fix_structured_data',
  'fix_canonical_tags',
  'link_sold_out_products',
  'review_paid_overlap',
  'fix_answer_prices',
  'fix_content_gaps',
  'fix_outdated_content',
  'fix_entity_signals',
  'fix_broken_citation_targets',
  'fix_underperforming_ai_landing_pages',
  'fix_internal_connectivity',
  'fix_prompt_content_coverage',
  'improve_low_ctr_pages',
  'align_search_and_ai_content',
  'close_competitor_gap',
  'close_citation_gap',
  'capture_competitor_cited_sources',
  'close_topic_coverage_gap',
  'compete_on_high_value_prompts',
  'capture_competitor_fanouts',
  'respond_to_competitor_momentum',
  'earn_competitor_source_presence',
  'create_content_for_competitor_gaps',
  'content_opportunity',
  'prompt_improve',
  'topic_competitor_gap',
  'topic_opportunity',
  'mention_review',
  'traffic_pages',
  'audit_page',
  'content_draft',
  'shopping_product',
  'shopping_category',
  'shopping_links',
  'bot_errors',
  'chat_finding',
  'business_hub_setup',
  'business_hub_numbers',
];

/**
 * The kinds sent from Product Visibility (ECOM-013): a product or a
 * category. The Actions page's "From Products" chip lists them.
 */
export const FROM_PRODUCTS_KINDS: readonly string[] = ['shopping_product', 'shopping_category'];

/**
 * Is this one of the kinds we have copy for?
 *
 * A guard, not a filter. Callers use it to choose between the written
 * presentation and the generic one — never to decide whether a row is real.
 */
export function isActionKind(value: string): value is ActionKind {
  return (ACTION_KINDS as readonly string[]).includes(value);
}
