/**
 * A request for one topic (a topic gap: the Overview's first moves and the
 * Opportunities card's Suggest content, or "+ New" around a topic): the
 * opportunity keeps the topic as its subject. A topic's clusters can wander
 * (a prompt about another engine, a benchmark), and another angle on a
 * covered need invites a different subject; without the topic named, the
 * model wrote a page about something else (Overview band, 1 Dec 2026).
 */

/** Words that say nothing about a topic, in the languages topic names are mostly written in. */
const STOP_WORDS = new Set(
  'a an and or the of for to in on at by with vs from your our best top how what why ve ile için bir en de da'.split(
    ' ',
  ),
);

/** Letters kept of a longer word: enough for "platforms" and "platformları" to meet. */
const STEM = 5;

const words = (text) =>
  String(text || '')
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const stem = (word) => (word.length > STEM ? word.slice(0, STEM) : word);

/** The words of a topic's name that carry it: no stop words. */
export function topicWords(name) {
  return [...new Set(words(name).filter((w) => !STOP_WORDS.has(w)))];
}

/**
 * Whether a text (an opportunity's title, a page's title and address) names
 * the topic: at least half of its words, by their first letters, so a plural
 * or a suffix still counts. A name with no such word never holds anything back.
 */
export function mentionsTopic(text, name) {
  const wanted = topicWords(name);
  if (!wanted.length) return true;
  const have = new Set(words(text).map(stem));
  const hits = wanted.filter((w) => have.has(stem(w))).length;
  return hits >= Math.ceil(wanted.length / 2);
}

/**
 * The brand's pages a topic it isn't seen for may be written on: only those
 * about the topic itself. With none, the opportunity is a new page.
 *
 * @template {{ url: string, title?: string|null, h1?: string|null }} P
 * @param {P[]} pages
 * @param {string} name
 * @returns {P[]}
 */
export function topicPages(pages, name) {
  return pages.filter((p) => mentionsTopic(`${p.title || ''} ${p.h1 || ''} ${p.url}`, name));
}

/**
 * What the model is told about the topic asked for; `unseen` when the brand
 * is seen in none of its answers.
 */
export function topicFocusInstruction({ name, unseen }) {
  return `The user asked for content on the topic "${name}". Every opportunity is about this topic: its title names "${name}" as written (the brand's own name for the topic, kept as is in any language), and its description says how the content answers it. Read the cluster's prompts through this topic; never make another subject, product or engine the title's subject. Another angle on a need stays on this topic too.${
    unseen
      ? ` The brand is seen in none of this topic's answers: decide "create", a new page about the topic, unless a listed page is clearly about the topic itself.`
      : ''
  }`;
}
