import { goneOf, hasPath, missedOn, type AnswerPath, type PathSource } from './answer-path';
import { jobsOf, type Job } from './jobs';
import { promptsOf, type ResultRow } from './results';

/** What to do after a simulation, in one list: pages to complete, articles to write, sites to be on. */

/** Prompts looked into for articles and sites: those left out on the most platforms first. */
export const MOST_ASKED = 20;
/** Suggestions on the summary. */
const ON_SUMMARY = 3;

/** A prompt to look into (read-answer-path.ts). */
export interface SuggestionAsk {
  /** The results' promptKey. */
  key: string;
  promptId: string;
  region: string;
  platforms: string[];
  /** Addresses that didn't open. */
  gone: string[];
}

export interface ArticleSuggestion {
  /** The prompt its way in opens on. */
  key: string;
  title: string;
  prompts: string[];
}
export type SiteSuggestion = Pick<PathSource, 'site' | 'kind' | 'answers' | 'rival'> & {
  key: string;
};
export interface PathSuggestions {
  articles: ArticleSuggestion[];
  sites: SiteSuggestion[];
}

/** Which prompts to look into, and how many more leave the brand out. */
export function asksOf(rows: ResultRow[]): { asks: SuggestionAsk[]; left: number } {
  const all = promptsOf(rows)
    .map(({ key, byPlatform }) => ({ key, of: [...byPlatform.values()] }))
    .filter(({ of }) => hasPath(of))
    .sort((a, b) => missedOn(b.of).absent.length - missedOn(a.of).absent.length);
  return {
    asks: all.slice(0, MOST_ASKED).map(({ key, of }) => ({
      key,
      promptId: of[0].promptId!,
      region: of[0].region,
      platforms: of.map((r) => r.platform),
      gone: goneOf(of),
    })),
    left: Math.max(0, all.length - MOST_ASKED),
  };
}

/** One article for a topic, never one for each of its prompts; each site once, by its most cited prompt. */
export function pathSuggestions(paths: { key: string; path: AnswerPath }[]): PathSuggestions {
  const articles = new Map<string, ArticleSuggestion>();
  const sites = new Map<string, SiteSuggestion>();
  for (const { key, path } of paths) {
    if (path.move === 'article') {
      const id = path.topic?.id ?? path.prompt.id;
      const had = articles.get(id);
      if (!had)
        articles.set(id, {
          key,
          title: path.topic?.name ?? path.prompt.text,
          prompts: [path.prompt.text],
        });
      else if (!had.prompts.includes(path.prompt.text)) had.prompts.push(path.prompt.text);
    }
    for (const { site, kind, answers, rival } of path.sources) {
      if (answers > (sites.get(site)?.answers ?? 0))
        sites.set(site, { key, site, kind, answers, rival });
    }
  }
  return {
    articles: [...articles.values()],
    sites: [...sites.values()].sort(
      (a, b) => b.answers - a.answers || a.site.localeCompare(b.site),
    ),
  };
}

export type Suggestion =
  | { kind: 'page'; job: Job }
  | { kind: 'article'; article: ArticleSuggestion }
  | { kind: 'site'; site: SiteSuggestion };

/** The first few of a stage: one of each kind before a second page. */
export function firstSuggestions(rows: ResultRow[], found: PathSuggestions | null): Suggestion[] {
  const here = new Set(rows.map((r) => r.promptKey));
  const pages = jobsOf(rows).map((job): Suggestion => ({ kind: 'page', job }));
  const [article] = found?.articles.filter((a) => here.has(a.key)) ?? [];
  const [site] = found?.sites.filter((s) => here.has(s.key)) ?? [];
  return [
    ...pages.slice(0, 1),
    ...(article ? [{ kind: 'article' as const, article }] : []),
    ...(site ? [{ kind: 'site' as const, site }] : []),
    ...pages.slice(1),
  ].slice(0, ON_SUMMARY);
}
