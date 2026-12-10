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
 * Two parts are measured, not enforced yet, and kept on the action's
 * `created` event so each kind's gap can be read: whether a working step
 * names its target (`steps`), and whether the place is an address or a site
 * rather than answers (`address`). Each kind's check becomes enforced once
 * its steps name their targets.
 *
 * Pure: the caller plans the tasks (tasks/plan.js) and decides what to do.
 */

/** The parts an action is held for, in the order they are reported. */
export const NET_ACTION_PARTS = Object.freeze(['targets', 'evidence', 'place', 'doneWhen']);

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
export function namesTargets(payload = {}) {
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
 * @param {{ payload?: Record<string, unknown>, plan?: object[], signals?: object[] }} action
 *   `plan`: planTasks' output, each with `taskKey`, `title` (its concrete
 *   one, else null) and `details`
 * @returns {{ missing: string[], named: { steps: boolean, address: boolean } }}
 *   `missing`: the parts it is held for, in NET_ACTION_PARTS' order; empty
 *   when it may be published
 */
export function netAction({ payload = {}, plan = [], signals = [] }) {
  const targets = namesTargets(payload);
  const address = namesAddress(payload, plan);
  const has = {
    targets,
    evidence: list(signals).some((signal) => signal && signal.id),
    place: address || (targets && ANSWER_ENTITIES.has(payload.targetEntity)),
    doneWhen: plan.some((task) => text(task.details?.doneWhen) || task.details?.check),
  };
  return {
    missing: NET_ACTION_PARTS.filter((part) => !has[part]),
    named: {
      steps: plan.some((task) => !measures(task.taskKey) && task.title),
      address,
    },
  };
}
