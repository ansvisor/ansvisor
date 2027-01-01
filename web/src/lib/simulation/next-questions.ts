import { wordStems } from '@/lib/fanout-words';

/**
 * What people ask after a prompt, and how the brand stands in the answers to
 * it. Two stored sources: the questions ChatGPT suggested under its answers
 * (prompt_results.follow_up_questions) and the ones Google lists as "People
 * also ask" for the prompt's keyword (prompt_demand.paa, only where those are
 * read). Nothing is asked of a model or a provider here.
 */

/** A stored answer, as prompt_results has it. */
export interface StoredAnswer {
  prompt_id?: string | null;
  platform: string | null;
  mention_count: number | null;
  citation_count: number | null;
  competitor_mentions: unknown;
  citations?: unknown;
  search_queries?: unknown;
  follow_up_questions?: unknown;
}

export type QuestionSource = 'chatgpt' | 'google';
/** As their owners write them: names, so the same in every language. */
export const SOURCE_NAMES: Record<QuestionSource, string> = {
  chatgpt: 'ChatGPT',
  google: 'Google',
};

export interface NextQuestion {
  text: string;
  sources: QuestionSource[];
  /** Every way it was written, to find it among the tracked prompts. */
  spellings: string[];
}

export interface Standing {
  answers: number;
  /** Of those, the ones that name the brand or cite its site. */
  present: number;
  /** The competitor most of them name. */
  rival: string | null;
  /** Just tracked from here, or saved until the plan has room. */
  fresh?: 'tracked' | 'waiting';
}

export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
const CLOSING = /[\s?？.!]+$/u;
/** A question as compared: no case, no closing punctuation. */
export const questionKey = (text: string) => clean(text).toLowerCase().replace(CLOSING, '');

/** Fewer words than this and the same ones may still ask something else. */
const LEAST_WORDS = 3;
/** Near-identical questions have one key: the same words, whatever their order and small words. */
function sameKey(text: string) {
  const stems = [...new Set(wordStems(text).map((w) => w.stem))].sort();
  return stems.length >= LEAST_WORDS ? stems.join(' ') : questionKey(text);
}

export const isChatGpt = ({ platform }: StoredAnswer) => Boolean(platform?.startsWith('chatgpt'));

/** Texts by how many answers hold them, each once an answer, the most first. */
export function counted(
  answers: StoredAnswer[],
  textsOf: (a: StoredAnswer) => unknown[],
  keyOf: (text: string) => string = questionKey,
) {
  const found = new Map<string, { text: string; answers: number; spellings: Set<string> }>();
  for (const answer of answers) {
    const seen = new Set<string>();
    for (const one of textsOf(answer)) {
      if (typeof one !== 'string') continue;
      const key = keyOf(one);
      if (!key) continue;
      const text = clean(one);
      const had = found.get(key) ?? { text, answers: 0, spellings: new Set() };
      had.spellings.add(text);
      if (!seen.has(key)) had.answers += 1;
      seen.add(key);
      found.set(key, had);
    }
  }
  return [...found].map(([key, one]) => ({ key, ...one })).sort((a, b) => b.answers - a.answers);
}

/** The questions of a prompt_demand.paa value, in Google's order. */
export const googleQuestions = (paa: unknown): string[] =>
  listOf((paa as { questions?: unknown } | null)?.questions).flatMap((q) => {
    const text = (q as { question?: unknown } | null)?.question;
    return typeof text === 'string' && text.trim() ? [clean(text)] : [];
  });

/**
 * The questions asked next: those in both sources first, then one of each in
 * turn, so neither pushes the other out.
 */
export function nextQuestions(
  { answers, google = [] }: { answers: StoredAnswer[]; google?: string[] },
  promptText: string,
  limit: number,
): NextQuestion[] {
  const own = new Set([questionKey(promptText), sameKey(promptText)]);
  const all = new Map<string, NextQuestion>();
  const queues: Record<QuestionSource, NextQuestion[]> = { chatgpt: [], google: [] };
  const add = (source: QuestionSource, key: string, text: string, spellings: Iterable<string>) => {
    if (own.has(key) || own.has(questionKey(text))) return;
    const had = all.get(key);
    if (had) {
      if (!had.sources.includes(source)) had.sources.push(source);
      had.spellings.push(...spellings);
      return;
    }
    const question = { text, sources: [source], spellings: [...spellings] };
    all.set(key, question);
    queues[source].push(question);
  };
  for (const { key, text, spellings } of counted(
    answers.filter(isChatGpt),
    (a) => listOf(a.follow_up_questions),
    sameKey,
  )) {
    add('chatgpt', key, text, spellings);
  }
  for (const text of google) add('google', sameKey(text), text, [text]);

  const both = queues.chatgpt.filter((q) => q.sources.length > 1);
  const chatgpt = queues.chatgpt.filter((q) => q.sources.length === 1);
  const turns = Array.from({ length: Math.max(chatgpt.length, queues.google.length) }, (_, i) => [
    chatgpt[i],
    queues.google[i],
  ]).flat();
  return [...both, ...turns].filter(Boolean).slice(0, limit);
}

/** How a question may be written as a tracked prompt. */
export const trackedSpellings = (questions: NextQuestion[]) => [
  ...new Set(
    questions.flatMap((q) =>
      q.spellings.flatMap((text) => {
        const bare = text.replace(CLOSING, '');
        return [text, bare, `${bare}?`];
      }),
    ),
  ),
];

/** The tracked prompt that asks this. */
export function trackedAs<T extends { text: string }>(
  question: NextQuestion,
  prompts: readonly T[],
): T | undefined {
  const keys = new Set(question.spellings.map(questionKey));
  return prompts.find((p) => keys.has(questionKey(p.text)));
}

export const namesBrand = (a: StoredAnswer) => Number(a.mention_count) > 0;
/** Named, or its site cited: as the rest of the app counts being in an answer. */
export const hasBrand = (a: StoredAnswer) => namesBrand(a) || Number(a.citation_count) > 0;

/** Competitors by how many of these answers name them, the most first. */
export function rivalsIn(answers: StoredAnswer[]): { name: string; answers: number }[] {
  const count = new Map<string, number>();
  for (const { competitor_mentions } of answers) {
    const names = new Set(
      (listOf(competitor_mentions) as { name?: unknown; mention_count?: unknown }[])
        .filter((c) => typeof c?.name === 'string' && Number(c.mention_count) > 0)
        .map((c) => clean(c.name as string)),
    );
    for (const name of names) count.set(name, (count.get(name) ?? 0) + 1);
  }
  return [...count]
    .map(([name, n]) => ({ name, answers: n }))
    .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name));
}

export const standingOf = (answers: StoredAnswer[]): Standing => ({
  answers: answers.length,
  present: answers.filter(hasBrand).length,
  rival: rivalsIn(answers)[0]?.name ?? null,
});

/** In about half of the answers or more, in some, in none; `unknown` without answers. */
export type StandingLevel = 'strong' | 'few' | 'absent' | 'unknown';
export function standingLevel(standing: Standing | null): StandingLevel {
  if (!standing?.answers) return 'unknown';
  if (!standing.present) return 'absent';
  return standing.present * 2 >= standing.answers ? 'strong' : 'few';
}
