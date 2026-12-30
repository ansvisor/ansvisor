/**
 * A page's words. Most languages put a space between words, so the text
 * split at its spaces is the count, as it has always been. Japanese,
 * Chinese and Thai don't: a whole paragraph is one "word" there, and a long
 * page read as nearly empty. A run of text in their letters is read with
 * Intl.Segmenter, which knows where a word ends (part of Node and of the
 * browsers the extension runs in, which read a page through this file too).
 *
 * The letters say how a run is read, not the page's `lang`: a Japanese page
 * marked as English, a page in two languages and a Japanese product's name
 * on an English page are each counted as written.
 */

/** Letters of the languages written without spaces between words. */
const UNSPACED_LETTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Made once, at the first run that needs it: making one loads its dictionary. Null without Intl.Segmenter. */
let segmenter;

function wordSegmenter() {
  if (segmenter === undefined) {
    try {
      // One dictionary reads all of them: the locale changes nothing in where a word ends.
      segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
    } catch {
      // A runtime older than the ones supported: the count by spaces stands.
      segmenter = null;
    }
  }
  return segmenter;
}

/**
 * How many words a page's text has.
 * @param {string} text the page's text, its runs of whitespace already single spaces
 * @returns {number}
 */
export function pageWordCount(text) {
  if (!text) return 0;
  let words = 0;
  for (const run of text.split(/\s+/)) {
    let inRun = 0;
    if (UNSPACED_LETTER.test(run) && wordSegmenter()) {
      for (const segment of wordSegmenter().segment(run)) if (segment.isWordLike) inRun += 1;
    }
    // A run is a word at the least, as it is at the spaces: "12", "★" and "—" stay counted.
    words += Math.max(inRun, 1);
  }
  return words;
}
