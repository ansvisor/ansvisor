/**
 * Tracked Prompts › Competitor: the prompts each tracked competitor is ahead
 * of the brand on. In a brand's first days they come from its first answers
 * (summarizeFirstResults), after them from the daily rollups
 * (rival_leads_daily, 00766).
 */

export interface RivalLead {
  /** The competitor's id. */
  id: string;
  name: string;
  /** The prompts it is ahead on. */
  promptIds: string[];
}

/** Ahead on the most prompts first, then by name. */
export const byMostPrompts = (a: RivalLead, b: RivalLead) =>
  b.promptIds.length - a.promptIds.length || a.name.localeCompare(b.name);

/** rival_leads_daily's answer; null when it isn't one (a brand the caller can't see). */
export function parseRivalLeads(data: unknown): RivalLead[] | null {
  if (!Array.isArray(data)) return null;
  return data
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
    .filter((r) => typeof r.id === 'string' && typeof r.name === 'string')
    .map((r) => ({
      id: r.id as string,
      name: r.name as string,
      promptIds: (Array.isArray(r.prompt_ids) ? r.prompt_ids : []).filter(
        (id): id is string => typeof id === 'string',
      ),
    }))
    .sort(byMostPrompts);
}

/** How many of the rows each competitor is ahead on, most first; the ones with none left out. */
export function countRivalLeads(
  leads: readonly RivalLead[],
  rows: readonly { id: string }[],
): { id: string; name: string; count: number }[] {
  const shown = new Set(rows.map((r) => r.id));
  return leads
    .map(({ id, name, promptIds }) => ({
      id,
      name,
      count: promptIds.filter((p) => shown.has(p)).length,
    }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
