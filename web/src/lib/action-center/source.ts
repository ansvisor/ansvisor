/**
 * Where an action came from (unified work, PR 1): the page a person sent it
 * from, or a Signal the nightly pass found. The `actions` table has no source
 * column; the action's kind says it (server from-*.js), and a Chat finding's
 * `payload.source` tells Chat apart from one added by hand.
 */

export const ACTION_SOURCES = [
  'signals',
  'audit',
  'content',
  'prompts',
  'traffic',
  'mentions',
  'products',
  'chat',
  'manual',
] as const;
export type ActionSource = (typeof ACTION_SOURCES)[number];

const SOURCE_BY_KIND: Record<string, ActionSource> = {
  audit_page: 'audit',
  content_opportunity: 'content',
  content_draft: 'content',
  topic_opportunity: 'content',
  prompt_improve: 'prompts',
  topic_competitor_gap: 'prompts',
  traffic_pages: 'traffic',
  bot_errors: 'traffic',
  mention_review: 'mentions',
  shopping_product: 'products',
  shopping_category: 'products',
  shopping_links: 'products',
};

/**
 * The action's source. Kinds a definition raises (and Business Hub's, which
 * the nightly pass raises too) are Signals.
 */
export function actionSource(action: {
  kind: string;
  payload?: Record<string, unknown> | null;
}): ActionSource {
  const byKind = SOURCE_BY_KIND[action.kind];
  if (byKind) return byKind;
  if (action.kind === 'chat_finding') {
    return action.payload?.source === 'manual' ? 'manual' : 'chat';
  }
  return 'signals';
}

/** Who works on it, for the Actions filter: anyone, an agent, or people only. */
export const ACTION_WORKERS = ['agent', 'people'] as const;
export type ActionWorker = (typeof ACTION_WORKERS)[number];

/** Whether the action matches the worker filter ('all' matches every action). */
export function matchesWorker(
  action: { agentWork?: boolean },
  worker: ActionWorker | 'all',
): boolean {
  if (worker === 'all') return true;
  return worker === 'agent' ? action.agentWork === true : action.agentWork !== true;
}
