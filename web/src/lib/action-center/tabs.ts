/** Actions › Today: where the Action Center opens, and where its Actions tab leads. */
export const ACTION_CENTER_TODAY = '/dashboard/action-center/today';

/** Actions › Playbook: the brand's 14-day road map (lib/playbooks). */
export const ACTION_CENTER_PLAYBOOK = '/dashboard/action-center/playbook';

/** Actions › All: every action, with its filters. */
export const ACTION_CENTER_ALL = '/dashboard/action-center/actions';

/**
 * The Actions tab's three views, in the switch's order (owner, 27 Dec 2026:
 * one place for the work). Each keeps its own address, so links, Chat and
 * bookmarks to it still open it.
 */
export const ACTION_VIEW_PAGES = [
  { key: 'today', href: ACTION_CENTER_TODAY },
  { key: 'playbook', href: ACTION_CENTER_PLAYBOOK },
  { key: 'all', href: ACTION_CENTER_ALL },
] as const;

export type ActionViewKey = (typeof ACTION_VIEW_PAGES)[number]['key'];

/** KPIs' page: opened from Actions › Summary, not a tab of its own. */
export const ACTION_CENTER_KPIS = '/dashboard/action-center/kpis';

/**
 * Needs review (AC-010): tasks an agent wrote without the exact page, the
 * change, Done when or how it is checked. No tab: its page is reached from
 * Today's Waiting for you, for admins and managers.
 */
export const ACTION_CENTER_REVIEW = '/dashboard/action-center/review';

/**
 * The Action Center's tabs, in order: Actions, Signals, Agents. Actions opens
 * on Today and holds Today, Playbook and All (ACTION_VIEW_PAGES), and is the
 * tab shown on KPIs. Agents is Agent Center, at its own address
 * (/dashboard/agents), so its menu section, its links and Chat's routes to
 * it stay as they are; it shows only with the new Chat on, a plan with
 * agents and its section on the person's menu. History's old address leads
 * to All. Needs review is no tab: its page stays, reached from Today.
 */
export const ACTION_CENTER_TABS = [
  { key: 'actions', href: ACTION_CENTER_TODAY },
  { key: 'signals', href: '/dashboard/action-center/signals' },
  { key: 'agents', href: '/dashboard/agents' },
] as const;

export type ActionCenterTabKey = (typeof ACTION_CENTER_TABS)[number]['key'];

/**
 * How many of the person's agents wait on them: their newest run needs them
 * (the "Needs your OK" a card on Agents › Your agents shows), archived ones
 * aside. The count beside the Agents tab, from the list that tab shows
 * (GET /api/chat/agents?view=mine).
 */
export function agentsWaitingOn(
  agents: readonly { status: string; lastRun: { status: string } | null }[],
): number {
  return agents.filter(
    (agent) => agent.status !== 'archived' && agent.lastRun?.status === 'needs_you',
  ).length;
}

/** The menu section of the Agents tab (menu access): Agent Center's, by its route. */
export const AGENTS_SECTION = 'agents';

const under = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** The tab a page is under: Actions on its three views and KPIs, and none off the tabs (Needs review). */
export function actionCenterTabOf(pathname: string): ActionCenterTabKey | null {
  if (
    under(pathname, ACTION_CENTER_KPIS) ||
    ACTION_VIEW_PAGES.some((view) => under(pathname, view.href))
  )
    return 'actions';
  return ACTION_CENTER_TABS.find((tab) => under(pathname, tab.href))?.key ?? null;
}
