/**
 * What "When did the change go live?" opens with (Proof Engine PR 2), from
 * what the drawer has read already: the kind of change its tasks are, the
 * page it is about, and how many prompts its measurement will compare. Pure:
 * nothing is read here.
 */

import type { KeptEntity } from '@/lib/action-center/affected';
import type { TaskType } from '@/lib/action-center/task-details';
import { isTopicTargetPayload } from '@/lib/action-center/topic-targets';
import type { LiveChangeType } from '@/lib/actions/action-center';

/** Most days back a change can be dated, as the server takes them (impact-ledger/manual.js). */
export const MAX_BACKDATE_DAYS = 30;
/** Fewer target prompts than this give no verdict (impact-ledger/method.js VERDICT_TARGET_PROMPTS). */
export const VERDICT_TARGET_PROMPTS = 3;

/** The ledger's kind of change for each kind of task (AC-004). */
const CHANGE_OF_TASK: Record<TaskType, LiveChangeType> = {
  content: 'content',
  on_page: 'content',
  product: 'content',
  technical: 'technical',
  outreach: 'outreach',
  pr: 'outreach',
};

/** The kind most of its tasks are; content on a tie or with none. */
export function liveChangeTypeOf(taskTypes: (TaskType | null | undefined)[]): LiveChangeType {
  const counts: Record<LiveChangeType, number> = { content: 0, technical: 0, outreach: 0 };
  for (const type of taskTypes) if (type) counts[CHANGE_OF_TASK[type]]++;
  if (counts.technical > counts.content && counts.technical >= counts.outreach) return 'technical';
  if (counts.outreach > counts.content && counts.outreach > counts.technical) return 'outreach';
  return 'content';
}

const isAddress = (value: string | null | undefined): value is string =>
  typeof value === 'string' && /^https?:\/\/\S+$/i.test(value.trim()) && value.length <= 2000;

/** The page it is about: its first kept page, else its first task's page, as a full address. */
export function livePageOf(
  entities: KeptEntity[] | null | undefined,
  taskUrls: (string | null | undefined)[],
): string {
  const kept = (entities ?? []).find(
    (e) => !e.removed && e.type.startsWith('page') && isAddress(e.key),
  );
  return (kept?.key ?? taskUrls.find(isAddress) ?? '').trim();
}

/** The prompts it kept and still has; null when the drawer hasn't read them. */
export function livePromptCount(entities: KeptEntity[] | null | undefined): number | null {
  if (!entities) return null;
  return entities.filter((e) => !e.removed && e.type.startsWith('prompt')).length;
}

/**
 * How many prompts its measurement will compare, as the server finds them
 * (impact-ledger/ship.js resolveTargets): a topic action's are its topics'
 * prompts (`topicPrompts`, the drawer's targets), not the topics it kept;
 * any other action's, the prompts it kept. Null while they haven't been
 * read, so the dialog warns about nothing yet.
 */
export function liveTargetPrompts(
  payload: Record<string, unknown> | null | undefined,
  entities: KeptEntity[] | null | undefined,
  topicPrompts: number | null | undefined,
): number | null {
  if (isTopicTargetPayload(payload)) return topicPrompts ?? null;
  return livePromptCount(entities);
}

/** A local day "YYYY-MM-DD", `back` days before today. */
export function localDay(now: Date, back = 0): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
