import { classifyDomain, normalizeDomain, type SourceCategory } from '@/lib/citations/classify';
import { isStoreSite } from '@/lib/citations/stores';
import type { PageType } from '@/lib/content/drafts';
import { detectPageType, type SiteType } from '@/lib/content/page-types';
import { checkableOnSite, wordStems } from '@/lib/fanout-words';
import type { ResultRow } from './results';

/**
 * The way into the answers: what a brand can do about a prompt whose answers
 * don't name it. Worked out from what tracking and Site Audit already keep:
 * no model and no provider is asked. What isn't known is said to be unknown,
 * never counted against the brand.
 */

/** Days of answers the questions, searches and sources are read from. */
export const PATH_DAYS = 30;
/** Days a tracked question's answers are counted over. */
export const STANDING_DAYS = 7;
const QUESTIONS = 5;
const SEARCHES = 6;
const SOURCES = 5;
/** Fewer answers than this suggest nothing. */
const LEAST_ANSWERS = 3;
/** Fewer citations than this say nothing of where AI looks. */
const LEAST_CITED = 5;
/** Audited pages, and their part of the site's known ones, from which "not on your site" holds. */
const LEAST_CHECKED = 5;
const CHECKED_SHARE = 0.5;
/** The part of a text's words a page has to carry. */
const CARRIED = 0.75;

export type PathMove = 'page' | 'article' | 'sources';
export const PATH_MOVES: PathMove[] = ['page', 'article', 'sources'];
/** Where a search's words are: `unfound` on none of the few pages checked. */
export type SearchPlace = 'here' | 'elsewhere' | 'absent' | 'unfound' | 'unchecked';
export type PathReader = 'learning' | 'comparing' | 'ready';
export type SourceKind = Extract<
  SourceCategory,
  'forum' | 'social' | 'editorial' | 'news' | 'review'
>;

export interface PathQuestion {
  text: string;
  /** Null: not tracked, so nothing is known of its answers. */
  tracked: Standing | null;
}
export interface Standing {
  answers: number;
  present: number;
  rival: string | null;
  /** Just tracked from here, or saved until the plan has room. */
  fresh?: 'tracked' | 'waiting';
}
export interface PathSearch {
  query: string;
  answers: number;
  place: SearchPlace;
  /** The other page that carries it. */
  url?: string;
}
export interface PathSource {
  site: string;
  kind: SourceKind;
  answers: number;
  /** Of those, the ones that name the brand. */
  named: number;
  rival: string | null;
}
export interface AnswerPath {
  prompt: { id: string; text: string };
  topic: { id: string; name: string; prompts: number } | null;
  questions: PathQuestion[];
  searches: PathSearch[];
  /** Pages Site Audit has checked, and those known of the site. */
  checked: number;
  known: number;
  page: { url: string; title: string | null; cited: boolean; checked: boolean } | null;
  links: { reader: PathReader; url: string; title: string }[];
  sources: PathSource[];
  /** Percent of the citations that went to the kinds of site listed; null with too few. */
  sourceShare: number | null;
  /** Null: too little is known to suggest one. */
  move: PathMove | null;
}

/** A stored answer, as prompt_results has it. */
export interface PathAnswer {
  prompt_id?: string | null;
  platform: string | null;
  mention_count: number | null;
  citation_count: number | null;
  competitor_mentions: unknown;
  citations?: unknown;
  search_queries?: unknown;
  follow_up_questions?: unknown;
}

export interface SitePage {
  url: string;
  title: string | null;
  h1: string | null;
  fetch_status: number | null;
}
export interface AuditedPage {
  url: string;
  terms: ReadonlySet<string>;
}

export interface PathInput {
  prompt: { id: string; text: string };
  topic: AnswerPath['topic'];
  /** Of the prompt, over PATH_DAYS. */
  answers: PathAnswer[];
  /** The platforms simulated. */
  platforms: string[];
  /** Tracked prompts among the questions, and their answers over STANDING_DAYS. */
  tracked: { id: string; text: string }[];
  standings: PathAnswer[];
  sitePages: SitePage[];
  audited: AuditedPage[];
  /** Addresses the last simulation didn't find. */
  gone: string[];
  siteType: SiteType;
  brandDomains: string[];
  competitorDomains: string[];
  /** source_site_roles by site. */
  roles: ReadonlyMap<string, string>;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
/** A question as compared: no case, no closing punctuation. */
export const questionKey = (text: string) =>
  clean(text)
    .toLowerCase()
    .replace(/[\s?？.!]+$/u, '');

const isChatGpt = ({ platform }: PathAnswer) => Boolean(platform?.startsWith('chatgpt'));
const namesBrand = (a: PathAnswer) => Number(a.mention_count) > 0;
/** Named, or its site cited: as the rest of the app counts being in an answer. */
const hasBrand = (a: PathAnswer) => namesBrand(a) || Number(a.citation_count) > 0;

/** Texts by how many answers hold them, each once an answer, the most first. */
function counted(answers: PathAnswer[], textsOf: (a: PathAnswer) => unknown[]) {
  const found = new Map<string, { text: string; answers: number }>();
  for (const answer of answers) {
    const seen = new Set<string>();
    for (const one of textsOf(answer)) {
      if (typeof one !== 'string') continue;
      const key = questionKey(one);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const had = found.get(key);
      if (had) had.answers += 1;
      else found.set(key, { text: clean(one), answers: 1 });
    }
  }
  return [...found.values()].sort((a, b) => b.answers - a.answers);
}

/** What ChatGPT suggested asking next, the most often suggested first. */
export const nextQuestions = (answers: PathAnswer[], promptText: string) =>
  counted(answers.filter(isChatGpt), (a) => list(a.follow_up_questions))
    .filter((q) => questionKey(q.text) !== questionKey(promptText))
    .slice(0, QUESTIONS)
    .map((q) => q.text);

const searchesOf = (answers: PathAnswer[]) =>
  counted(answers.filter(isChatGpt), (a) =>
    list(a.search_queries).map((s) => (s as { query?: unknown } | null)?.query),
  ).slice(0, SEARCHES);

/** The competitor most of these answers name. */
function topRival(answers: PathAnswer[]): string | null {
  const count = new Map<string, number>();
  for (const { competitor_mentions } of answers) {
    const names = new Set(
      (list(competitor_mentions) as { name?: unknown; mention_count?: unknown }[])
        .filter((c) => typeof c?.name === 'string' && Number(c.mention_count) > 0)
        .map((c) => clean(c.name as string)),
    );
    for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
}

const standingOf = (answers: PathAnswer[]): Standing => ({
  answers: answers.length,
  present: answers.filter(hasBrand).length,
  rival: topRival(answers),
});

/** Written without spaces, so its words can't be told apart. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}]/u;

/** The words to look for on a page; none for a text that can't be checked by words. */
const stemsOf = (text: string) =>
  UNSPACED.test(text)
    ? []
    : [...new Set(wordStems(text).map((w) => w.stem))].filter(checkableOnSite);

const carries = (terms: ReadonlySet<string>, stems: string[]) =>
  stems.length > 0 && stems.filter((s) => terms.has(s)).length >= Math.ceil(stems.length * CARRIED);

const addressOf = (url: string) => (URL.canParse(url) ? new URL(url) : null);
/** One page however its address is written. */
const pageKey = (url: string) => {
  const at = addressOf(url);
  return at
    ? `${at.hostname.replace(/^www\./, '')}${at.pathname.replace(/\/+$/, '')}`.toLowerCase()
    : url;
};
/** A home page, a language's too: never the page for one question. */
const isHome = (url: string) =>
  /^\/?([a-z]{2}(-[a-z]{2})?)?\/?$/i.test(addressOf(url)?.pathname ?? '');

interface Cited {
  url: string;
  title: string | null;
  site: string;
}
const citedIn = (answer: PathAnswer): Cited[] =>
  (list(answer.citations) as { url?: unknown; title?: unknown }[]).flatMap((c) => {
    const at = typeof c?.url === 'string' ? addressOf(c.url) : null;
    return at
      ? [
          {
            url: `${at.origin}${at.pathname}`,
            title: typeof c.title === 'string' ? c.title : null,
            site: normalizeDomain(at.hostname),
          },
        ]
      : [];
  });

/** The sites these answers cite that no address list places: their kept roles are read. */
export function unplacedSites(
  answers: PathAnswer[],
  domains: { brandDomains: string[]; competitorDomains: string[] },
): string[] {
  const sites = new Set(answers.flatMap(citedIn).map((c) => c.site));
  return [...sites].filter((site) => classifyDomain(site, domains) === 'other');
}

const ROLE_KINDS: Record<string, SourceKind> = {
  community: 'forum',
  social: 'social',
  publication: 'editorial',
  review: 'review',
};
const KINDS = new Set<SourceCategory>(['forum', 'social', 'editorial', 'news', 'review']);

/**
 * Where a person can speak up or be written about, among the sites cited. A
 * site whose kind isn't known is left out: it may be a store.
 */
function sourcesOf(answers: PathAnswer[], input: PathInput) {
  const sites = new Map<string, { answers: Set<PathAnswer>; pages: Cited[] }>();
  for (const answer of answers) {
    for (const cited of citedIn(answer)) {
      const site = sites.get(cited.site) ?? { answers: new Set(), pages: [] };
      site.answers.add(answer);
      site.pages.push(cited);
      sites.set(cited.site, site);
    }
  }
  let all = 0;
  let open = 0;
  const found: PathSource[] = [];
  for (const [site, { answers: citing, pages }] of sites) {
    const category = classifyDomain(site, input);
    if (category === 'you') continue;
    all += citing.size;
    const role = input.roles.get(site);
    if (isStoreSite({ category, role, pages })) continue;
    const kind = KINDS.has(category)
      ? (category as SourceKind)
      : category === 'other' && role
        ? ROLE_KINDS[role]
        : undefined;
    if (!kind) continue;
    open += citing.size;
    const of = [...citing];
    found.push({
      site,
      kind,
      answers: of.length,
      named: of.filter(namesBrand).length,
      rival: topRival(of),
    });
  }
  return {
    sources: found
      .sort((a, b) => b.answers - a.answers || a.site.localeCompare(b.site))
      .slice(0, SOURCES),
    sourceShare: all >= LEAST_CITED ? (100 * open) / all : null,
  };
}

const READERS: Partial<Record<PageType, PathReader>> = {
  guide: 'learning',
  blog_post: 'learning',
  docs_faq: 'learning',
  help_faq: 'learning',
  definition: 'learning',
  buying_guide: 'learning',
  sizing_guide: 'learning',
  comparison: 'comparing',
  alternatives: 'comparing',
  best_of: 'comparing',
  category_page: 'comparing',
  collection_page: 'comparing',
  feature_page: 'comparing',
  solution_page: 'comparing',
  integration: 'comparing',
  destination_page: 'comparing',
  product_page: 'ready',
  pricing: 'ready',
  itinerary: 'ready',
};

/** The brand's own pages for the prompt, the best first: those cited, then those whose title fits. */
function ownPagesOf(answers: PathAnswer[], input: PathInput) {
  const gone = new Set([
    ...input.gone.map(pageKey),
    ...input.sitePages
      .filter((p) => p.fetch_status === 404 || p.fetch_status === 410)
      .map((p) => pageKey(p.url)),
  ]);
  const known = new Map(input.sitePages.map((p) => [pageKey(p.url), p]));
  const pages = new Map<
    string,
    { url: string; title: string | null; cited: number; fits: number }
  >();
  const stems = stemsOf(`${input.prompt.text} ${input.topic?.name ?? ''}`);
  const fitsOf = (title: string) => {
    const terms = new Set(wordStems(title).map((w) => w.stem));
    return stems.length ? stems.filter((s) => terms.has(s)).length / stems.length : 0;
  };
  for (const answer of answers) {
    const own = new Map(
      citedIn(answer)
        .filter((c) => classifyDomain(c.site, input) === 'you')
        .map((c) => [pageKey(c.url), c]),
    );
    for (const [key, { url, title }] of own) {
      const had = pages.get(key);
      if (had) had.cited += 1;
      else {
        const name = known.get(key)?.title ?? title;
        pages.set(key, { url, title: name, cited: 1, fits: fitsOf(name ?? '') });
      }
    }
  }
  for (const [key, page] of known) {
    const fits = fitsOf(`${page.title ?? ''} ${page.h1 ?? ''}`);
    if (!pages.has(key) && fits > 0) {
      pages.set(key, { url: page.url, title: page.title ?? page.h1, cited: 0, fits });
    }
  }
  return [...pages]
    .filter(([key, p]) => !gone.has(key) && !isHome(p.url))
    .map(([key, p]) => ({ key, ...p }))
    .sort((a, b) => b.cited - a.cited || b.fits - a.fits || a.url.localeCompare(b.url));
}

export function answerPath(input: PathInput): AnswerPath {
  const { prompt, topic, answers, audited } = input;
  const simulated = answers.filter((a) => a.platform && input.platforms.includes(a.platform));
  const known = Math.max(input.sitePages.length, audited.length);

  const own = ownPagesOf(simulated, input);
  const promptStems = stemsOf(prompt.text);
  const best = own.find(
    (p) =>
      p.cited > 0 || carries(new Set(wordStems(p.title ?? '').map((w) => w.stem)), promptStems),
  );
  const outline = best && audited.find((p) => pageKey(p.url) === best.key);

  // Enough of the site has been checked, and the page itself.
  const enough =
    input.sitePages.length > 0 &&
    audited.length >= LEAST_CHECKED &&
    audited.length >= known * CHECKED_SHARE &&
    (!best || Boolean(outline));
  const searches = searchesOf(answers).map(({ text: query, answers: count }): PathSearch => {
    const stems = stemsOf(query);
    const at = (place: SearchPlace, url?: string) => ({
      query,
      answers: count,
      place,
      ...(url && { url }),
    });
    if (!stems.length || !audited.length) return at('unchecked');
    if (outline && carries(outline.terms, stems)) return at('here');
    const other = audited.find((p) => p !== outline && carries(p.terms, stems));
    if (other) return at('elsewhere', other.url);
    return at(enough ? 'absent' : 'unfound');
  });

  const trackedBy = new Map(input.tracked.map((p) => [questionKey(p.text), p.id]));
  const questions = nextQuestions(answers, prompt.text).map((text): PathQuestion => {
    const id = trackedBy.get(questionKey(text));
    return {
      text,
      tracked: id ? standingOf(input.standings.filter((a) => a.prompt_id === id)) : null,
    };
  });

  const { sources, sourceShare } = sourcesOf(simulated, input);
  const links: AnswerPath['links'] = [];
  for (const reader of ['learning', 'comparing', 'ready'] as const) {
    const page = own.find(({ url, title, cited, fits }) => {
      const type = detectPageType({ url, title }, input.siteType);
      return title && (cited > 0 || fits >= 0.5) && type && READERS[type] === reader;
    });
    if (page) links.push({ reader, url: page.url, title: page.title! });
  }

  const page = best
    ? { url: best.url, title: best.title, cited: best.cited > 0, checked: Boolean(outline) }
    : null;
  return {
    prompt,
    topic,
    questions,
    searches,
    checked: audited.length,
    known,
    page,
    links,
    sources,
    sourceShare,
    move: moveOf({
      answers: simulated.length,
      page,
      searches,
      sources,
      sourceShare,
      siteKnown: input.sitePages.length > 0,
    }),
  };
}

/** The step the data speaks for; null where it speaks for none. */
function moveOf({
  answers,
  page,
  searches,
  sources,
  sourceShare,
  siteKnown,
}: Pick<AnswerPath, 'page' | 'searches' | 'sources' | 'sourceShare'> & {
  answers: number;
  siteKnown: boolean;
}): PathMove | null {
  if (answers < LEAST_ANSWERS) return null;
  if (sourceShare !== null && sourceShare >= 50 && sources.length > 1) return 'sources';
  if (page) return missingOn({ page, searches }).length ? 'page' : null;
  return siteKnown ? 'article' : null;
}

/** The searches the page doesn't carry, or may not. */
export const missingOn = ({ page, searches }: Pick<AnswerPath, 'page' | 'searches'>) =>
  page ? searches.filter((s) => s.place !== 'here') : searches;

/** The searches not found on any page, of those that could be looked for. */
export function siteGaps(searches: PathSearch[]) {
  const looked = searches.filter((s) => s.place !== 'unchecked');
  return {
    missing: looked.filter((s) => s.place === 'absent' || s.place === 'unfound').length,
    of: looked.length,
  };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Where a prompt's simulated answers leave the brand out, or only mention it. */
export function missedOn(rows: ResultRow[]) {
  return {
    absent: rows.filter((r) => r.page.named === 0).map((r) => r.platform),
    passing: rows
      .filter((r) => r.page.named > 0 && r.page.tell === 'mentioned')
      .map((r) => r.platform),
  };
}

/** Whether there is a way in to look for; a deleted prompt has no answers to read. */
export const hasPath = (rows: ResultRow[]) => {
  const { absent, passing } = missedOn(rows);
  return absent.length + passing.length > 0 && UUID.test(rows[0].promptKey);
};
