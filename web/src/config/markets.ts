/**
 * Every country a brand's market can be and every language its prompts and
 * suggestions can be in. The names come from the browser (Intl.DisplayNames),
 * in the reader's language; the pickers show the common ones first
 * (REGIONS, LANGUAGES in prompt-options.ts), then the rest A to Z.
 */

import { ANSWER_PROVIDER_COUNTRIES } from './answer-provider-countries';

/**
 * ISO 3166-1 alpha-2: the countries tracking can ask AI answers from (the
 * answer provider's list, Antarctica aside), so a brand's market is always
 * one its prompts are tracked in.
 */
export const ALL_COUNTRY_CODES: readonly string[] = ANSWER_PROVIDER_COUNTRIES.filter(
  (code) => code !== 'AQ',
);

/**
 * ISO 639 codes: the languages AI platforms answer in, with the regional
 * forms people pick on their own (Brazilian Portuguese, Latin American
 * Spanish, Traditional Chinese, Canadian French).
 */
// prettier-ignore
export const ALL_LANGUAGE_CODES: readonly string[] = [
  'en', 'de', 'fr', 'es', 'tr', 'ja', 'pt', 'hi', 'ko', 'it', 'nl', 'sv', 'ar', 'af',
  'sq', 'am', 'hy', 'az', 'eu', 'be', 'bn', 'bs', 'bg', 'my', 'ca', 'zh', 'hr', 'cs',
  'da', 'et', 'fil', 'fi', 'gl', 'ka', 'el', 'gu', 'ha', 'he', 'hu', 'is', 'ig', 'id',
  'ga', 'jv', 'kn', 'kk', 'km', 'rw', 'ku', 'ky', 'lo', 'lv', 'lt', 'lb', 'mk', 'mg',
  'ms', 'ml', 'mt', 'mi', 'mr', 'mn', 'ne', 'no', 'ps', 'fa', 'pl', 'pa', 'ro', 'ru',
  'sr', 'si', 'sk', 'sl', 'so', 'sw', 'tg', 'ta', 'tt', 'te', 'th', 'ti', 'tk', 'uk',
  'ur', 'ug', 'uz', 'vi', 'cy', 'xh', 'yo', 'zu', 'zh-Hant', 'pt-BR', 'es-419', 'fr-CA',
];
