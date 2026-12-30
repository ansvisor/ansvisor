/**
 * Where in an answer a brand first appears (#4241): at its beginning, middle or
 * end, by thirds of the text a reader sees. Not the brand's position, which
 * counts the brands named before it (response-parser.js).
 *
 * The text measured is the one mentions are found in (matchableText), so the
 * place follows the mention count's rules: every name, every language, no link
 * addresses and no source lists. Formatting marks and runs of spaces don't
 * count towards its length, nor does a list of links that closes the answer.
 *
 * A very short answer has no beginning, middle or end: it reads 'short', and
 * the shares leave it out. Null means the answer doesn't name the brand (or,
 * on a stored row that does, that it was saved before the place was read).
 */

/** The places an answer's shares are split into, in reading order. */
export const PLACES = ['beginning', 'middle', 'end'];

/** An answer of fewer words than this is 'short'. */
export const MIN_WORDS = 60;

/** Scripts written without spaces between words: about two letters make one. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/gu;
const UNSPACED_LETTERS_PER_WORD = 2;
const WORD = /[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu;

/** A line that is one link and nothing else, as a list of sources writes them. */
const LINK_LINE =
  /^[ \t>]*(?:[-*+•][ \t]+|\d{1,3}[.)][ \t]+)?(?:\[\d+\]:?[ \t]*)?(?:\*\*)?(?:\[[^\]]*\]\([^)\s]+\)|<?https?:\/\/\S+>?)(?:\*\*)?[ \t.]*$/;
/** A short line above them ("## Sources", "Kaynaklar:"). */
const isListHeading = (line) =>
  /^[ \t]*#{1,6}[ \t]+\S/.test(line) || /^[^.!?]{1,40}:[ \t*]*$/.test(line);

/**
 * The answer without the list of links that closes it, and that list's
 * heading. One link alone may be the answer's last word, so it stays.
 */
export function withoutClosingLinks(text) {
  const lines = String(text ?? '').split('\n');
  let end = lines.length;
  let links = 0;
  while (end > 0 && (lines[end - 1].trim() === '' || LINK_LINE.test(lines[end - 1]))) {
    end -= 1;
    if (lines[end].trim() !== '') links += 1;
  }
  if (links < 2) return String(text ?? '');
  if (end > 0 && isListHeading(lines[end - 1])) end -= 1;
  // Nothing but links: the list is the answer.
  return end === 0 ? String(text ?? '') : lines.slice(0, end).join('\n');
}

/** The text with Markdown's marks taken out and every run of spaces as one. */
function visible(text) {
  return text
    .replace(/^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/^[ \t>]*(?:#{1,6}[ \t]+|[-*+•][ \t]+)/gm, '')
    .replace(/\[\^?\d+\]/g, '')
    .replace(/\*\*|__|`|\|/g, ' ')
    .replace(/\s+/g, ' ');
}

/** About how many words a text has, in any script. */
export function wordCount(text) {
  const unspaced = (text.match(UNSPACED) ?? []).length;
  const spaced = (text.replace(UNSPACED, ' ').match(WORD) ?? []).length;
  return spaced + Math.ceil(unspaced / UNSPACED_LETTERS_PER_WORD);
}

/**
 * A reader of one answer's places: give it the matchable text and its body (the
 * same text without the closing links), then ask by where a name starts.
 *
 * @param {string} body
 * @returns {(index: number | null | undefined) => 'beginning'|'middle'|'end'|'short'|null}
 */
export function placeReader(body) {
  let measured = null;
  return (index) => {
    if (index === null || index === undefined || index < 0) return null;
    if (!measured) {
      const text = visible(body);
      measured = { length: text.trim().length, short: wordCount(text) < MIN_WORDS };
    }
    if (measured.short) return 'short';
    // Named only in the closing links: at the very end.
    if (index >= body.length) return 'end';
    const before = visible(body.slice(0, index)).trimStart().length;
    return PLACES[Math.min(2, Math.floor((before * 3) / Math.max(1, measured.length)))];
  };
}
