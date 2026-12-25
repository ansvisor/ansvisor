import { foldLetters } from '../letters.js';

/**
 * Questions compared as words (Content › FAQs, #3867): two ask the same when
 * most of their words do, whatever the case, marks, order or endings. Pure.
 */

export const MAX_QUESTION_CHARS = 300;
export const MAX_ANSWER_CHARS = 1000;
/** Google Ads takes no longer phrase, nor one of more words. */
export const MAX_KEYWORD_CHARS = 80;
const MAX_KEYWORD_WORDS = 10;
/** Letters of a word compared: an ending ("kahvenin", "kahvesi") isn't another word. */
const STEM_CHARS = 5;
/** Share of the words two questions share to be the same one. */
const SAME_SHARE = 0.75;

/** Words that make a question one and say nothing of what it asks. */
const EMPTY = new Set(
  (
    'the a an and or of to in on for with is are be do does did can could will would should how what which who when where why it its this that these those my your i you ' +
    'mi mu ne nasil hangi kac kim neden niye nerede ve veya ile icin bir bu su o da de midir nedir var yok ' +
    'der die das ein eine ist sind wie was welche welcher und oder fur mit im ' +
    'le la les un une des est sont que quel quelle comment pour avec et ou ' +
    'el los las una es son como cual para con y'
  ).split(' '),
);

export const clip = (text, max) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();

/** A text's telling words, each cut to its stem. */
export function stemsOf(text) {
  const words = foldLetters(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !EMPTY.has(w));
  return new Set(words.map((w) => [...w].slice(0, STEM_CHARS).join('')));
}

/** How many stems two sets share. */
export function sharedStems(a, b) {
  let n = 0;
  for (const stem of a) if (b.has(stem)) n += 1;
  return n;
}

/** Whether two questions ask the same thing in nearly the same words. */
export function sameQuestion(a, b) {
  const left = a instanceof Set ? a : stemsOf(a);
  const right = b instanceof Set ? b : stemsOf(b);
  if (!left.size || !right.size) return false;
  const shared = sharedStems(left, right);
  return shared / (left.size + right.size - shared) >= SAME_SHARE;
}

/** A question as it is kept: one line that ends with a question mark, or null. */
export function questionText(value) {
  const text = clip(value, MAX_QUESTION_CHARS);
  return text.length > 3 && /[?？؟]$/u.test(text) ? text : null;
}

/** A Google search as it is measured: lower case, no marks, or null when Google Ads takes none like it. */
export function keywordText(value) {
  const text = String(value ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s'-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text || text.length > MAX_KEYWORD_CHARS || text.split(' ').length > MAX_KEYWORD_WORDS) {
    return null;
  }
  return text;
}
