/**
 * What the composer's @ menu references (CHAT-02 items 15–17, agentic
 * update): a chart, metric or table on the page (the page's own, W1-08), a
 * tracked prompt, one of the brand's pages, an open Action Center task, or a
 * sharp change (See why on Visibility › Overview, never listed in the menu).
 * A pick shows as a chip by its label; the type, id and scope go with the
 * message, never on screen.
 */

export const CHAT_REFERENCE_TYPES = [
  'chart',
  'metric',
  'table',
  'prompt',
  'page',
  'task',
  'change',
] as const;
export type ChatReferenceType = (typeof CHAT_REFERENCE_TYPES)[number];

export interface ChatReference {
  type: ChatReferenceType;
  /** The object's handle: a row id, a page's address, a chart's key. Never shown. */
  id: string;
  label: string;
  /** Where on the page it was (a chart's filters), for the run. */
  scope?: Record<string, string>;
}

/**
 * A sharp change a message is about, and what of it the person took off the
 * box: See why sends the change with its days and its platform as chips, and
 * a chip taken off is theirs to take off. Null without one.
 */
export function changeOfMessage(
  scope:
    | {
        context?: { chips: readonly { key: string; value?: string }[] };
        references?: readonly { type: string; id: string; scope?: Record<string, string> }[];
      }
    | null
    | undefined,
): { id: string; days: string | null; without: ('platform' | 'days')[] } | null {
  const change = scope?.references?.find((ref) => ref.type === 'change');
  if (!change) return null;
  const chip = (key: string) =>
    scope?.context?.chips.find((item) => item.key === key)?.value?.trim() ?? '';
  return {
    id: change.id,
    // Its days as the question See why wrote says them.
    days: change.scope?.days || null,
    without: [
      ...(chip('filter:platform') ? [] : (['platform'] as const)),
      // Its own days, both of them: a page's preset ("24h/") isn't the change's.
      ...(/^\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/.test(chip('dates')) ? [] : (['days'] as const)),
    ],
  };
}

/** The most rows the @ menu lists (CHAT-02 item 16). */
export const MAX_REFERENCES = 8;

/** The longest search the @ menu sends. */
export const MAX_REFERENCE_QUERY = 100;

/**
 * A search as a pattern part: what PostgREST's filters read as their own
 * (%, _, \, the * PostgREST reads as % in like and ilike, and the commas
 * and brackets of or()) becomes a space.
 */
export function referenceQuery(q: string): string {
  return q
    .slice(0, MAX_REFERENCE_QUERY)
    .replace(/[%_*\\,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The menu's rows from each source's matches, in turn (a prompt, a page, a
 * task, then again), so one source doesn't fill it; an object twice is
 * listed once.
 */
export function pickReferences(
  lists: readonly (readonly ChatReference[])[],
  max = MAX_REFERENCES,
): ChatReference[] {
  const out: ChatReference[] = [];
  const seen = new Set<string>();
  for (let i = 0; out.length < max && lists.some((list) => i < list.length); i += 1) {
    for (const list of lists) {
      const ref = list[i];
      if (!ref || out.length >= max) continue;
      const key = `${ref.type}:${ref.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ref);
    }
  }
  return out;
}

/** A page's address as a label: no scheme, no trailing slash ("ansvisor.com/pricing"). */
export const pageLabel = (url: string) =>
  url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
