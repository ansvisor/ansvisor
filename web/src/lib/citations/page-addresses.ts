/**
 * One page, however its address was given. AI platforms add their own tags to
 * a link (utm_source=chatgpt.com), so a page cited with and without them came
 * as two rows, each with a part of its citations. The rule is Competitor
 * Gaps' (00778): addresses that differ only by scheme, www, utm tags, a text
 * fragment or the closing slash are one page. Any other query stays, as it
 * can name another page.
 */

/** The address without the tags a platform added to it. */
export function untaggedAddress(url: string): string {
  return url
    .replace(/#:~:.*$/, '')
    .replace(/(?<=[?&])utm_[a-z_]+=[^&#]*(&|(?=#|$))/gi, '')
    .replace(/[?&]+(?=#|$)/, '');
}

function pageKey(url: string): string {
  return untaggedAddress(url)
    .replace(/^https?:\/\/(www\.)?/i, '')
    .replace(/\/(?=[?#]|$)/, '');
}

interface AddressRow {
  url: string;
  title: string | null;
  total_citations: number;
  results_citing: number;
  models: string[] | null;
}

/**
 * The rows with each page once, most cited first: its citations and answers
 * added up, its platforms together, and the address and title of its most
 * cited row, without the platform's tags. An answer that gives two addresses
 * of a page counts in each, as the rows hold counts only.
 */
export function mergePageAddresses<T extends AddressRow>(rows: T[]): T[] {
  const pages = new Map<string, T>();
  const ranked = rows.slice().sort((a, b) => Number(b.total_citations) - Number(a.total_citations));
  for (const row of ranked) {
    const key = pageKey(row.url);
    const page = pages.get(key);
    if (!page) {
      pages.set(key, { ...row, url: untaggedAddress(row.url) });
      continue;
    }
    page.total_citations = Number(page.total_citations) + Number(row.total_citations);
    page.results_citing = Number(page.results_citing) + Number(row.results_citing);
    page.models = [...new Set([...(page.models ?? []), ...(row.models ?? [])])];
    page.title ||= row.title;
  }
  return [...pages.values()].sort((a, b) => Number(b.total_citations) - Number(a.total_citations));
}
