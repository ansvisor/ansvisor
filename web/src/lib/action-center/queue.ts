import type { ActionItem } from '@/lib/actions/action-center';

/**
 * Where Today opens an action, and where the action came from, for the tag
 * beside its title. A source is read from what the action already says: its
 * category, or the kind a page's "send to the Action Center" gives it. One
 * raised by the nightly check alone has none.
 */

/** The sources a tag names, in order. */
export const QUEUE_SOURCES = ['lost', 'content_plan', 'opportunities', 'site_audit'] as const;
export type QueueSource = (typeof QUEUE_SOURCES)[number];

/** Where Today opens an action: in the Actions list's drawer. */
export const actionHref = (id: string) =>
  `/dashboard/action-center/actions?action=${encodeURIComponent(id)}`;

/** The kinds a page's "send to the Action Center" gives, by the source it shows as. */
const SOURCE_KINDS: Record<Exclude<QueueSource, 'lost'>, readonly string[]> = {
  // Content › Plan opens a draft in the Content Editor; its Start sends it as Team (CE-015).
  content_plan: ['content_draft'],
  // Content › Opportunities (#857) and an Insights Opportunities topic (VIS-011).
  opportunities: ['content_opportunity', 'topic_opportunity'],
  // A Site Audit report's page.
  site_audit: ['audit_page'],
};

/**
 * Where an action came from: Lost for a Recover action (visibility, citations
 * or traffic lost, as Lost this week sends), and the page that sent it.
 */
export function actionSources(action: Pick<ActionItem, 'kind' | 'category'>): QueueSource[] {
  return QUEUE_SOURCES.filter((source) =>
    source === 'lost' ? action.category === 'recover' : SOURCE_KINDS[source].includes(action.kind),
  );
}
