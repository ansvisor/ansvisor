import type { ActionItem } from '@/lib/actions/action-center';
import { isReminderKind } from '@/lib/action-center/focus';

/**
 * Today's queue (development plan, item 02): the focus, then what is up
 * next, with chips that show only the actions from one source.
 *
 * Nothing here ranks. The order is the server's (GET /api/action-center/today),
 * the one the focus and the Chat Inbox's daily suggestion use, so Today,
 * the Inbox and Slack never suggest different work. A source is read from
 * what the action already says: its category, or the kind a page's "send
 * to the Action Center" gives it. An action can have more than one source,
 * or none (one raised by the nightly check alone shows under All only).
 */

/** The sources a chip shows, in the chips' order. */
export const QUEUE_SOURCES = [
  'lost',
  'content_plan',
  'opportunities',
  'site_audit',
  'daily',
] as const;
export type QueueSource = (typeof QUEUE_SOURCES)[number];
export type QueueChip = 'all' | QueueSource;

/** Where Today opens an action: in the Actions list's drawer. */
export const actionHref = (id: string) =>
  `/dashboard/action-center/actions?action=${encodeURIComponent(id)}`;

/** How many actions "Up next" lists after the focus. */
export const UP_NEXT_ITEMS = 7;

/** The kinds a page's "send to the Action Center" gives, by the source it shows as. */
const SOURCE_KINDS: Record<Exclude<QueueSource, 'lost' | 'daily'>, readonly string[]> = {
  // Content › Plan opens a draft in the Content Editor; its Start sends it as Team (CE-015).
  content_plan: ['content_draft'],
  // Content › Opportunities (#857) and an Insights Opportunities topic (VIS-011).
  opportunities: ['content_opportunity', 'topic_opportunity'],
  // A Site Audit report's page.
  site_audit: ['audit_page'],
};

/**
 * Where an action came from: Lost for a Recover action (visibility, citations
 * or traffic lost, as Lost this week sends), the page that sent it, and
 * Daily suggestion for the Inbox's pick of the day.
 */
export function actionSources(
  action: Pick<ActionItem, 'kind' | 'category'>,
  suggested: boolean,
): QueueSource[] {
  return QUEUE_SOURCES.filter((source) => {
    if (source === 'lost') return action.category === 'recover';
    if (source === 'daily') return suggested;
    return SOURCE_KINDS[source].includes(action.kind);
  });
}

/** Whether an action with these sources shows under a chip. */
export const inChip = (sources: readonly QueueSource[], chip: QueueChip) =>
  chip === 'all' || sources.includes(chip);

/** How many of the queue's actions each chip shows. */
export function chipCounts(queue: readonly { sources: readonly QueueSource[] }[]) {
  const counts = { all: queue.length } as Record<QueueChip, number>;
  for (const source of QUEUE_SOURCES) {
    counts[source] = queue.filter((item) => item.sources.includes(source)).length;
  }
  return counts;
}

/** The chips to show: All, then each source with an action in the queue; none with no source. */
export function shownChips(counts: Record<QueueChip, number>): QueueChip[] {
  const sources = QUEUE_SOURCES.filter((source) => counts[source] > 0);
  return sources.length > 0 ? ['all', ...sources] : [];
}

/** The server's ranking as the queue reads it. */
export interface QueueOrder {
  /** Best first: Today's three, then the Next seven. */
  ids: string[];
  /** The Inbox's pick of the day, when it is in the ranking. */
  suggestedId: string | null;
  /** The ranked actions after those ten. */
  more: number;
}

/** The server's ranking, read defensively: ids each once, the pick, and the count after them. */
export function readQueueOrder(body: unknown): QueueOrder {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const ids: string[] = [];
  let suggestedId: string | null = null;
  for (const list of [record.today, record.next]) {
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || typeof entry !== 'object') continue;
      const { id, suggested } = entry as { id?: unknown; suggested?: unknown };
      if (typeof id !== 'string' || ids.includes(id)) continue;
      ids.push(id);
      if (suggested === true && suggestedId === null) suggestedId = id;
    }
  }
  const more = typeof record.more === 'number' && record.more > 0 ? Math.floor(record.more) : 0;
  return { ids, suggestedId, more };
}

/** What decides whether a ranked action is up next. */
export interface UpNextCandidate {
  id: string;
  kind: string;
  status: string;
  assigneeId: string | null;
}

/**
 * Up next: the ranking's actions after the person's focus, in its order, as
 * the focus would take them: open (new or in progress), unassigned or
 * theirs, not a reminder and not skipped. At most UP_NEXT_ITEMS.
 */
export function upNextIds(input: {
  ranking: readonly string[];
  focusIds: ReadonlySet<string>;
  actions: ReadonlyMap<string, UpNextCandidate>;
  skipped: ReadonlySet<string>;
  userId: string;
}): string[] {
  const { ranking, focusIds, actions, skipped, userId } = input;
  return ranking
    .filter((id) => {
      const action = actions.get(id);
      return (
        action !== undefined &&
        !focusIds.has(id) &&
        (action.status === 'new' || action.status === 'in_progress') &&
        (action.assigneeId === null || action.assigneeId === userId) &&
        !isReminderKind(action.kind) &&
        !skipped.has(id)
      );
    })
    .slice(0, UP_NEXT_ITEMS);
}
