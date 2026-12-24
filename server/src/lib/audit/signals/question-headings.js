/**
 * Headings phrased as a question ("How do I export my data?", "Kargo ne
 * kadar sürer"): the passage under one is what an AI engine lifts for the
 * question it matches. Any language by a closing question mark; English and
 * Turkish also by their question words, as a heading often drops the mark.
 */

/**
 * Each language's question patterns, matched on the heading as
 * `questionText` gives it (lower case; Turkish letters read as plain ones).
 */
export const QUESTION_PATTERNS = {
  en: [
    /^(?:how|what|why|which|when|where|who|whose|whom)(?![\p{L}'’])/u,
    // "Can I", "Is it", "Do you": a verb first, then whom it asks about. "Do more with" isn't one.
    /^(?:can|could|should|would|will|do|does|did|is|are|was|were|has|have)\s(?:i|you|we|they|it|he|she|my|your|our|their|its|the|a|an|this|that|these|those|there)(?![\p{L}'’])/u,
  ],
  tr: [
    /(?<!\p{L})(?:nasil|nedir|neden|nicin|niye|hangi\p{L}*|ne zaman|ne kadar|nerede|nereye|nereden|kimdir|kac\p{L}*|neler\p{L}*)(?!\p{L})/u,
    // The question particle, on its own: "iade edilir mi", "güvenli midir", "ücretli misiniz".
    /(?<!\p{L})m[iu](?:s[iu]n(?:[iu]z)?|y[iu][mz]|d[iu]r|yd[iu])?(?!\p{L})/u,
  ],
};

/** A heading as the patterns read it: lower case, ı/İ as i and Turkish's other letters as their plain ones. */
export function questionText(text) {
  return String(text ?? '')
    .replace(/[İı]/g, 'i')
    .toLowerCase()
    .replace(/i̇/g, 'i')
    .replace(/[üöşçğ]/g, (c) => ({ ü: 'u', ö: 'o', ş: 's', ç: 'c', ğ: 'g' })[c])
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Whether a heading is phrased as a question in a language: it ends in a
 * question mark (in any script), or, in a language with patterns, one of them matches.
 * @param {string} heading
 * @param {string|null} language a two-letter code
 */
export function isQuestionHeading(heading, language) {
  const text = questionText(heading);
  if (/[?？؟]$/.test(text)) return true;
  return (QUESTION_PATTERNS[language] ?? []).some((re) => re.test(text));
}
