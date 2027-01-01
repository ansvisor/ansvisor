import type { OwnPage, PageFact, PageSays, ResultRow } from './results';

/**
 * What the brand's own pages say of the things customers look for, as read
 * when the simulation ran (server lib/simulation/page-facts.js). It explains
 * a result and never changes one.
 */

/** What can be done about first. */
export const PAGE_SAYS: PageSays[] = ['missing', 'no', 'unsure', 'yes'];

/** Several pages as one: any that has it settles it, any not read leaves it open. */
const STRONGEST: PageSays[] = ['yes', 'no', 'unsure', 'missing'];

/**
 * What the cited pages say of these needs, those to add first. Null when no
 * page was read.
 */
export function factsOn(pages: OwnPage['pages'], needs: string[]): PageFact[] | null {
  const live = pages.filter((p) => p.state !== 'gone');
  if (!live.some((p) => p.facts)) return null;
  const facts = [...new Set(needs)].map(
    (need) =>
      live
        .map((p): PageFact => p.facts?.find((f) => f.need === need) ?? { need, says: 'unsure' })
        .sort((a, b) => STRONGEST.indexOf(a.says) - STRONGEST.indexOf(b.says))[0],
  );
  return facts.sort((a, b) => PAGE_SAYS.indexOf(a.says) - PAGE_SAYS.indexOf(b.says));
}

export type NeedsBySays = Record<PageSays, string[]>;

export const bySays = (facts: PageFact[]): NeedsBySays => ({
  yes: facts.filter((f) => f.says === 'yes').map((f) => f.need),
  no: facts.filter((f) => f.says === 'no').map((f) => f.need),
  missing: facts.filter((f) => f.says === 'missing').map((f) => f.need),
  unsure: facts.filter((f) => f.says === 'unsure').map((f) => f.need),
});

/** A page as it was read, for the way into the answers. */
export interface ReadPage {
  url: string;
  says: NeedsBySays;
}

/** The pages read for these results, each once. */
export function readPages(rows: ResultRow[]): ReadPage[] {
  const pages = new Map<string, PageFact[]>();
  for (const { url, facts } of rows.flatMap((r) => r.page.pages)) {
    if (!facts) continue;
    const had = pages.get(url) ?? [];
    pages.set(url, [...had, ...facts.filter((f) => !had.some((h) => h.need === f.need))]);
  }
  return [...pages].map(([url, facts]) => ({ url, says: bySays(facts) }));
}
