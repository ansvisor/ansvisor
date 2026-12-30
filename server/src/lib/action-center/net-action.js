/**
 * The net action rule (AC maturity plan, PR 3): an action is published only
 * when it says what it is about, where, how anyone knows it's done, and on
 * what evidence. One that can't stays a signal: its finding waits in the
 * queue (action_candidates), its signals stay open on the Signals page, and
 * the night tries again once the evidence names more.
 *
 * What each part takes today (the owner's "kademeli" choice, 12-10):
 *
 *  - targets: the prompts, pages, topics, competitors, sources, queries,
 *    platforms or regions it is about, by name or id. A count alone isn't
 *    one: "your visibility fell" names nothing to work on;
 *  - evidence: the signals it was found from;
 *  - place: where the work is done. A page or file's address (a task's Where
 *    or URL, the pages it names, a new page's suggested address), a
 *    third-party site, or the AI answers and search results of the prompts,
 *    topics or queries it names;
 *  - done when: a task's own Done when, or its template's (every template
 *    task has one on the web, en.json actionCenter.taskDoneWhen).
 *
 * Two parts are measured, and kept on the action's `created` event so each
 * kind's gap can be read: whether a working step names its target (`steps`),
 * and whether the place is an address or a site rather than answers
 * (`address`). `steps` is enforced, as a fifth part, for the kinds in
 * STEPS_REQUIRED: each PR that makes a kind's steps name their targets adds
 * it there (AC queue, 12-10).
 *
 * Pure: the caller plans the tasks (tasks/plan.js) and decides what to do.
 */

/** The parts an action is held for, in the order they are reported. */
export const NET_ACTION_PARTS = Object.freeze([
  'targets',
  'evidence',
  'place',
  'doneWhen',
  'steps',
]);

/**
 * The kinds held when no working step names their target: those whose steps
 * do (AC queue 1, 12-10: the technical and Site Audit fixes; 1b adds the
 * content gap, outdated content and internal link fixes; queue 2 the AI
 * traffic and Google Analytics ones; queue 3 the competitor ones; queue 4
 * the third-party source ones; queue 5 the Search Console and fan-out ones;
 * queue 6 the country, platform and paid overlap ones; #4232 the prices).
 */
export const STEPS_REQUIRED = Object.freeze(
  new Set([
    'align_search_and_ai_content',
    'bridge_links',
    'capture_ai_traffic',
    'capture_fanout_opportunities',
    'close_citation_gap',
    'close_competitor_gap',
    'compete_on_high_value_prompts',
    'convert_search_demand',
    'earn_third_party_citations',
    'earn_third_party_presence',
    'expand_country_visibility',
    'expand_platform_visibility',
    'fix_answer_prices',
    'fix_broken_citation_targets',
    'fix_canonical_tags',
    'fix_content_gaps',
    'fix_crawler_access',
    'fix_entity_signals',
    'fix_internal_connectivity',
    'fix_low_scores',
    'fix_outdated_content',
    'fix_structured_data',
    'fix_underperforming_ai_landing_pages',
    'improve_low_ctr_pages',
    'product_pages_optimize',
    'protect_ai_traffic_pages',
    'protect_converting_ai_pages',
    'protect_organic_on_ai_pages',
    'protect_platform_visibility',
    'recover_after_competitor_gains',
    'recover_ai_traffic',
    'recover_platform_visibility',
    'recover_search_performance',
    'respond_to_competitor_momentum',
    'review_paid_overlap',
    // Named by product, with the ones in stock to link to (#4233).
    'link_sold_out_products',
    'scale_ai_landing_pages',
  ]),
);

/** Targets whose answers or search results are where their work shows. */
const ANSWER_ENTITIES = new Set([
  'prompts',
  'topics',
  'queries',
  'competitors',
  'platforms',
  'regions',
]);
/** Targets that are places themselves: a page's address, a site. */
const PLACE_ENTITIES = new Set(['pages', 'sources']);

const list = (value) => (Array.isArray(value) ? value : []);
const text = (value) => (typeof value === 'string' ? value.trim() : '');
const isAddress = (value) => /^https?:\/\//i.test(text(value));

/** A task that checks or measures, rather than does the work. */
const measures = (taskKey) => /^(validate_|measure_)/.test(taskKey ?? '');

/** Whether the payload names what the action is about. */
function namesTargets(payload = {}) {
  return (
    list(payload.targets).some((target) => text(target?.label) || text(target?.id)) ||
    list(payload.targetIds).some((id) => text(String(id ?? ''))) ||
    list(payload.promptIds).length > 0 ||
    list(payload.pages).some(isAddress)
  );
}

/** Whether the action names an address or a site to work on. */
function namesAddress(payload, plan) {
  if (list(payload.pages).some(isAddress)) return true;
  if (
    PLACE_ENTITIES.has(payload.targetEntity) &&
    list(payload.targets).some((target) => text(target?.id) || text(target?.label))
  ) {
    return true;
  }
  return plan.some(
    (task) =>
      text(task.details?.where) || text(task.details?.url) || list(task.details?.links).length,
  );
}

/**
 * Whether an action is net, and what it lacks.
 *
 * @param {{ kind?: string, payload?: Record<string, unknown>, plan?: object[], signals?: object[] }} action
 *   `kind`: its definition's id, for STEPS_REQUIRED; `plan`: planTasks'
 *   output, each with `taskKey`, `title` (its concrete one, else null) and
 *   `details`
 * @returns {{ missing: string[], named: { steps: boolean, address: boolean } }}
 *   `missing`: the parts it is held for, in NET_ACTION_PARTS' order; empty
 *   when it may be published
 */
export function netAction({ kind, payload = {}, plan = [], signals = [] }) {
  const targets = namesTargets(payload);
  const address = namesAddress(payload, plan);
  const steps = plan.some((task) => !measures(task.taskKey) && task.title);
  const has = {
    targets,
    evidence: list(signals).some((signal) => signal && signal.id),
    place: address || (targets && ANSWER_ENTITIES.has(payload.targetEntity)),
    doneWhen: plan.some((task) => text(task.details?.doneWhen) || task.details?.check),
    steps: steps || !STEPS_REQUIRED.has(kind),
  };
  return {
    missing: NET_ACTION_PARTS.filter((part) => !has[part]),
    named: { steps, address },
  };
}
