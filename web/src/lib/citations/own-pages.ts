/**
 * Citations › Summary › Your pages (#4264, #4265): which of the brand's own
 * pages its citations come from, and which two take turns on a prompt. The
 * counting is own_cited_pages (00808); the rules of what is said are here.
 */

/** Fewer answers citing the site than this, and its pages aren't compared. */
export const OWN_PAGES_MIN_ANSWERS = 50;

/** One page in this share of those answers or more: the brand depends on it. */
export const DEPENDENT_SHARE = 0.4;

/** With fewer cited pages than this, one of them always leads: nothing to say. */
export const DEPENDENT_MIN_PAGES = 3;

export interface OwnCitedPage {
  url: string;
  /** The answers citing it. */
  answers: number;
  /** The prompts those answers are to. */
  prompts: number;
}

export interface OwnPagePairPrompt {
  id: string;
  text: string;
  /** The prompt's answers citing the site; its shares are of these. */
  answers: number;
  main: number;
  other: number;
}

export interface OwnPagePair {
  /** The page cited more on the pair's prompts, and the one cited less. */
  main: { url: string; answers: number };
  other: { url: string; answers: number };
  /** The pair's prompts' answers citing the site. */
  answers: number;
  /** Those citing both pages. */
  together: number;
  promptCount: number;
  /** The first 50, most answers first. */
  prompts: OwnPagePairPrompt[];
}

export interface OwnCitedPages {
  /** The answers citing the brand's site. */
  answers: number;
  pageCount: number;
  /** The four cited in most of them. */
  pages: OwnCitedPage[];
  /** The answers citing one of the first three; null before 00812. */
  topThree: number | null;
  pairCount: number;
  /** The prompts of all the pairs, each once. */
  promptCount: number;
  /** The first 50, most prompts first. */
  pairs: OwnPagePair[];
}

const num = (v: unknown) => Number(v) || 0;
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

/** own_cited_pages' answer, each pair's more cited page first. */
export function readOwnCitedPages(data: unknown): OwnCitedPages | null {
  if (!data || typeof data !== 'object') return null;
  const read = data as Record<string, unknown>;
  return {
    answers: num(read.answers),
    pageCount: num(read.pageCount),
    pages: list(read.pages).map((p) => ({
      url: String(p.url ?? ''),
      answers: num(p.answers),
      prompts: num(p.prompts),
    })),
    topThree: typeof read.topThree === 'number' ? read.topThree : null,
    pairCount: num(read.pairCount),
    promptCount: num(read.promptCount),
    pairs: list(read.pairs).map((p) => {
      const a = { url: String(p.urlA ?? ''), answers: num(p.citedA) };
      const b = { url: String(p.urlB ?? ''), answers: num(p.citedB) };
      const swap = b.answers > a.answers;
      return {
        main: swap ? b : a,
        other: swap ? a : b,
        answers: num(p.answers),
        together: num(p.together),
        promptCount: num(p.promptCount),
        prompts: list(p.prompts).map((q) => ({
          id: String(q.id ?? ''),
          text: String(q.text ?? ''),
          answers: num(q.answers),
          main: num(swap ? q.citedB : q.citedA),
          other: num(swap ? q.citedA : q.citedB),
        })),
      };
    }),
  };
}

/** The page most of the brand's citations hang on, or null when none does. */
export function dependentPage(read: OwnCitedPages): OwnCitedPage | null {
  const top = read.pages[0];
  if (!top || read.answers < OWN_PAGES_MIN_ANSWERS || read.pageCount < DEPENDENT_MIN_PAGES) {
    return null;
  }
  return top.answers / read.answers >= DEPENDENT_SHARE ? top : null;
}

/** How a page is named: its site, and its path as people read it (null for the home page). */
export function ownPageName(url: string): { site: string; path: string | null } {
  try {
    const u = new URL(url);
    const site = u.host.replace(/^www\./, '');
    const path = `${u.pathname}${u.search}`;
    if (path === '/') return { site, path: null };
    try {
      return { site, path: decodeURI(path) };
    } catch {
      return { site, path };
    }
  } catch {
    return { site: url, path: null };
  }
}
