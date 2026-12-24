/**
 * The language a brand's tasks are written in: its `brands.language`, as
 * one of the web app's locales. Task titles and specs are stored as text
 * (concrete.js, the task writer), so they are written in the brand's
 * language when they are made, not translated when they are read.
 */

/** The web app's locales (web/messages): the languages tasks are written in. */
export const TASK_LOCALES = Object.freeze([
  'en',
  'tr',
  'de',
  'fr',
  'es',
  'it',
  'nl',
  'pl',
  'pt-BR',
  'ja',
  'ko',
  'zh-CN',
  'ar',
]);

/** A brand's language as stored ('pt', 'zh') for the locale it maps to. */
const ALIASES = Object.freeze({ pt: 'pt-BR', zh: 'zh-CN' });

/** Each locale's name in English, as the task writer's prompt names it. */
const NAMES = Object.freeze({
  en: 'English',
  tr: 'Turkish',
  de: 'German',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  nl: 'Dutch',
  pl: 'Polish',
  'pt-BR': 'Brazilian Portuguese',
  ja: 'Japanese',
  ko: 'Korean',
  'zh-CN': 'Simplified Chinese',
  ar: 'Arabic',
});

/**
 * The locale a brand's tasks are written in: 'tr' for 'tr' or 'tr-TR',
 * 'pt-BR' for 'pt', 'zh-CN' for 'zh'; English for none or one the app
 * doesn't have.
 */
export function taskLocale(language) {
  if (typeof language !== 'string' || !language.trim()) return 'en';
  const value = language.trim().replace('_', '-');
  const exact = TASK_LOCALES.find((locale) => locale.toLowerCase() === value.toLowerCase());
  if (exact) return exact;
  const base = value.split('-')[0].toLowerCase();
  if (ALIASES[base]) return ALIASES[base];
  return TASK_LOCALES.includes(base) ? base : 'en';
}

/** The brand's language by name in English ("Turkish"), for a model's prompt. */
export function taskLanguageName(language) {
  return NAMES[taskLocale(language)];
}
