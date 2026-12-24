export const LANGUAGE_NAMES = {
  en: 'English',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  tr: 'Turkish',
  ja: 'Japanese',
  pt: 'Portuguese',
  hi: 'Hindi',
  ko: 'Korean',
  it: 'Italian',
  nl: 'Dutch',
  sv: 'Swedish',
  ar: 'Arabic',
};

const DISPLAY_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });

/**
 * A language's English name from its ISO 639 code ("pl" → "Polish"), or null
 * when the code names no language. Brands and suggestions may be in any
 * language, not only the ones the app's screens are in.
 */
function displayName(code) {
  if (typeof code !== 'string' || !/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(code)) return null;
  try {
    const name = DISPLAY_NAMES.of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}

/** Whether a code names a language: one of the list above, or any ISO 639 code. */
export function isLanguageCode(code) {
  return Object.hasOwn(LANGUAGE_NAMES, code) || displayName(code) !== null;
}

export function getLanguageName(code) {
  return LANGUAGE_NAMES[code] || displayName(code) || 'English';
}

/**
 * A language as a brand or a Language rule names it ("tr", "pt-BR",
 * "Turkish", "English (US)", "US English") as its two-letter code, or null
 * for one not known here. A code on its own ("pl", "pl-PL") is taken as it
 * is; a two-letter word before a name is a region ("US", "UK"), not one.
 */
export function languageCodeOf(value) {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  const words = text.split(/[^\p{L}]+/u).filter(Boolean);
  if (!words.length) return null;
  if (LANGUAGE_NAMES[words[0]]) return words[0];
  const code = Object.keys(LANGUAGE_NAMES).find((c) =>
    words.includes(LANGUAGE_NAMES[c].toLowerCase()),
  );
  if (code) return code;
  return /^[a-z]{2}(?:[-_][a-z]{2,4})?$/.test(text) ? words[0] : null;
}
