/**
 * What a suggested topic's name is (the owner, 2026-12-11), for every step
 * that asks a model for topics: setup, the Topics refresh's research, and
 * the naming of the topics found in the brand's own data
 * (topic-data-suggestions.js). Also how two names, or a name and a search,
 * are compared: by their words, so "Çocuk pantolonları" is "Çocuk pantolon"
 * and "cocuk-pantolon" in a page's address is too.
 */

import { normalizeTokens } from './gsc-suggestions.js';

/** How many of the brand's topic names a model is told not to repeat. */
const AVOID_NAMES_MAX = 150;

/**
 * A short category or area, the way a person files prompts, never a
 * question; the questions are its prompts.
 */
export const SHORT_TOPIC_RULE =
  'Each topic is a short category or area of 1-3 words, such as a product category ("Running shoes", "School uniforms") or a field ("Email marketing", "AEO"). Never a question or a sentence: the questions come later, as the topic\'s prompts.';

/**
 * The names the brand already has or decided on: the model is told not to
 * suggest them again, nor a synonym or near-duplicate of them, which an exact
 * match after the fact can't catch.
 */
export function formatAvoidNames(names) {
  const list = [...new Set((names ?? []).map((n) => String(n).trim()).filter(Boolean))].slice(
    0,
    AVOID_NAMES_MAX,
  );
  if (!list.length) return '';
  return `\nThe brand already tracks or has decided on these topics. Do NOT suggest any of them again, nor a synonym or near-duplicate of one (for example "Kids apparel" when "Kids clothing" is listed):\n${list.map((n) => `  • ${n}`).join('\n')}\n`;
}

/**
 * Lower case without accents, so a page address written without them
 * ("cocuk") reads as the word ("Çocuk"). Turkish's dotless ı is an i.
 */
export function foldText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ı/g, 'i');
}

/** A text's meaningful words, folded (gsc-suggestions' tokens). */
export function topicWords(text) {
  return normalizeTokens(foldText(text));
}

/**
 * The same word, an ending aside: equal, or the shorter (4 letters or
 * more) begins the longer ("pantolon", "pantolonlar"; "shoe", "shoes").
 */
export function sameWord(a, b) {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short);
}

const holdsAll = (words, others) => words.every((w) => others.some((o) => sameWord(w, o)));

/**
 * Whether a topic of these words covers a text of those: all of the
 * topic's words are in the text ("Çocuk pantolon" covers "kız çocuk
 * pantolon modelleri"), or the text's are all in the topic's ("pantolon").
 * Both are word lists from topicWords.
 */
export function coversText(nameWords, textWords) {
  if (!nameWords.length || !textWords.length) return false;
  return holdsAll(nameWords, textWords) || holdsAll(textWords, nameWords);
}

/**
 * Two names for the same topic: the same words, endings and case aside
 * ("Çocuk pantolonları", "çocuk pantolon"). One name inside another
 * ("Marketing", "AI Marketing") is a different topic.
 */
export function sameTopicName(a, b) {
  const x = topicWords(a);
  const y = topicWords(b);
  return x.length > 0 && y.length > 0 && holdsAll(x, y) && holdsAll(y, x);
}
