import type { FanoutPromptCoverage, FanoutSubQuery } from '@/lib/actions/fanout';

/**
 * Words AI adds to your prompts (Prompts › Fan-outs, owner's mockup, 21 Dec
 * 2026): the words of the web searches AI ran for a tracked prompt, read
 * against the prompt's own words. Added are in the search and not the
 * prompt, kept in both, dropped in the prompt and not the search; each
 * counted by the searches that ran it (timesSearched), so a word is weighed
 * by how often AI searched with it.
 *
 * Words meet as the site audit's page outline keeps them (server
 * page-matching.js `tokens`, 00604): folded, three letters or more, a plain
 * plural as its singular, cut to seven letters. So the same stem says
 * whether an audited page carries the word ("On your site").
 */

/**
 * The filler words page-matching.js leaves out of an outline, for every
 * language a brand writes in: the same list (fanout-words.test.ts checks),
 * so a word is never shown missing from a page only because the outline
 * skips it.
 */
export const OUTLINE_FILLER: Record<string, string> = {
  en:
    'the and for with what which who how why when where are was were can could should would ' +
    'does did best top your you our their this that these those from into about than then ' +
    'them they its has have had not but all any more most some such only also very just ' +
    'use using used get make way ways vs versus guide list',
  tr:
    've ile icin bir bu su ne nasil neden niye hangi hangisi en daha cok az gibi olan olarak ' +
    'mi mu ki ya veya ama fakat her tum hepsi kadar sonra once ise iyi rehber rehberi liste ' +
    'listesi nedir nelerdir neler nerede zaman sizin bizim icinde uzerine hakkinda',
  de:
    'und der die das den dem des ein eine einen einem einer fur mit wie was wer welche welcher ' +
    'ist sind von zum zur auf bei aus nach uber oder aber auch beste besten ihr ihre unsere',
  fr:
    'les des une pour avec comment quel quelle quels quelles dans sur par est sont aux qui que ' +
    'quoi meilleur meilleure meilleurs meilleures votre vos notre nos guide liste',
  es:
    'los las una unos unas para con como cual cuales que del por son mejor mejores sus nuestro ' +
    'nuestra guia lista',
  it: 'gli una per con come quale quali che del della dei delle sono migliore migliori nostro',
  pt: 'uma para com como qual quais que dos das sao melhor melhores nosso nossa guia lista',
  nl: 'het een voor met hoe wat welke van zijn beste onze',
};

/** As page-matching.js `fold`: lower case, marks off, ı as i, ß as ss. */
export function fold(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .replace(/ı/g, 'i')
    .replace(/ß/g, 'ss');
}

const FILLER = new Set(Object.values(OUTLINE_FILLER).join(' ').split(' ').map(fold));
/** The years an outline skips too; they're still words AI adds, just not checkable on a page. */
const OUTLINE_YEARS = new Set(['2024', '2025', '2026', '2027']);
const STEM_LENGTH = 7;

/** A text's words as { stem, word }, in order: the outline's stems, filler left out. */
export function wordStems(text: string): { stem: string; word: string }[] {
  const out: { stem: string; word: string }[] = [];
  for (const raw of fold(text).match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (raw.length < 3 || FILLER.has(raw)) continue;
    const word =
      raw.length > 4 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw;
    out.push({ stem: word.slice(0, STEM_LENGTH), word: raw });
  }
  return out;
}

/** Whether a page's outline can hold the word: a year never is in one. */
export function checkableOnSite(stem: string): boolean {
  return !OUTLINE_YEARS.has(stem);
}

/**
 * The stems of an audited page's main content (site_audits.page_outline,
 * 00604), its menus and footer left out: those are on every page.
 */
export function outlineTerms(outline: unknown): Set<string> {
  const { sections } = (outline ?? {}) as { sections?: unknown };
  return new Set(
    (Array.isArray(sections) ? sections : [])
      .flatMap((s: { terms?: unknown } | null) => (Array.isArray(s?.terms) ? s.terms : []))
      .filter((term): term is string => typeof term === 'string'),
  );
}

export const WORD_KINDS = ['added', 'kept', 'dropped'] as const;
export type WordKind = (typeof WORD_KINDS)[number];

export interface FanoutWord {
  stem: string;
  /** The form searched most. */
  word: string;
  /** Searches with the word (dropped: searches that left it out). */
  searches: number;
  /** Of every search for a tracked prompt, 0–1. */
  share: number;
  /** A few of those searches, most run first. */
  queries: string[];
  /** The tracked prompts behind them, most searches first. */
  prompts: { id: string; text: string }[];
}

export interface FanoutWords {
  /** Searches for a tracked prompt: each answer's sub-queries, summed. */
  searches: number;
  added: FanoutWord[];
  kept: FanoutWord[];
  dropped: FanoutWord[];
}

const QUERIES_KEPT = 3;

/** Every word kind, most searched first, from the window's sub-queries. */
export function fanoutWords(subQueries: FanoutSubQuery[]): FanoutWords {
  type Acc = {
    searches: number;
    forms: Map<string, number>;
    queries: { q: string; n: number }[];
    prompts: Map<string, { id: string; text: string; n: number }>;
  };
  const maps: Record<WordKind, Map<string, Acc>> = {
    added: new Map(),
    kept: new Map(),
    dropped: new Map(),
  };
  let searches = 0;
  const count = (
    kind: WordKind,
    stem: string,
    word: string,
    sq: FanoutSubQuery,
    prompts: { id: string; text: string }[],
  ) => {
    const acc =
      maps[kind].get(stem) ??
      maps[kind]
        .set(stem, { searches: 0, forms: new Map(), queries: [], prompts: new Map() })
        .get(stem)!;
    acc.searches += sq.timesSearched;
    acc.forms.set(word, (acc.forms.get(word) ?? 0) + sq.timesSearched);
    acc.queries.push({ q: sq.query, n: sq.timesSearched });
    for (const p of prompts) {
      const kept = acc.prompts.get(p.id) ?? { ...p, n: 0 };
      kept.n += sq.timesSearched;
      acc.prompts.set(p.id, kept);
    }
  };

  for (const sq of subQueries) {
    if (!sq.sourcedPrompts.length || sq.timesSearched <= 0) continue;
    searches += sq.timesSearched;
    const inQuery = new Map(wordStems(sq.query).map((w) => [w.stem, w.word]));
    const inPrompts = new Map<string, { word: string; prompts: { id: string; text: string }[] }>();
    for (const p of sq.sourcedPrompts) {
      for (const w of wordStems(p.text)) {
        const entry = inPrompts.get(w.stem) ?? { word: w.word, prompts: [] };
        if (!entry.prompts.some((x) => x.id === p.id)) entry.prompts.push(p);
        inPrompts.set(w.stem, entry);
      }
    }
    for (const [stem, word] of inQuery) {
      const prompt = inPrompts.get(stem);
      if (prompt) count('kept', stem, word, sq, prompt.prompts);
      else count('added', stem, word, sq, sq.sourcedPrompts);
    }
    for (const [stem, { word, prompts }] of inPrompts) {
      if (!inQuery.has(stem)) count('dropped', stem, word, sq, prompts);
    }
  }

  const list = (kind: WordKind): FanoutWord[] =>
    [...maps[kind]]
      .map(([stem, acc]) => ({
        stem,
        word: [...acc.forms].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
        searches: acc.searches,
        share: searches ? acc.searches / searches : 0,
        queries: acc.queries
          .sort((a, b) => b.n - a.n || a.q.localeCompare(b.q))
          .slice(0, QUERIES_KEPT)
          .map((q) => q.q),
        prompts: [...acc.prompts.values()]
          .sort((a, b) => b.n - a.n || a.text.localeCompare(b.text))
          .map(({ id, text }) => ({ id, text })),
      }))
      .sort((a, b) => b.searches - a.searches || a.word.localeCompare(b.word));

  return { searches, added: list('added'), kept: list('kept'), dropped: list('dropped') };
}

/** A word AI adds often enough to write for: in this share of the searches or more. */
export const FREQUENT_WORD_SHARE = 0.1;

export interface FanoutWordKpis {
  /** Answers whose platform ran a web search, of every tracked answer. */
  answersSearched: number;
  answers: number;
  /** Searches per answer that searched; null without one. */
  searchesPerAnswer: number | null;
  /** Added words in FREQUENT_WORD_SHARE of the searches or more. */
  frequentAdded: FanoutWord[];
}

export function fanoutWordKpis(
  words: FanoutWords,
  coverage: FanoutPromptCoverage[],
): FanoutWordKpis {
  const answers = coverage.reduce((sum, p) => sum + p.totalRuns, 0);
  const answersSearched = coverage.reduce((sum, p) => sum + p.runsWithFanout, 0);
  return {
    answersSearched,
    answers,
    searchesPerAnswer: answersSearched ? words.searches / answersSearched : null,
    frequentAdded: words.added.filter((w) => w.share >= FREQUENT_WORD_SHARE),
  };
}
