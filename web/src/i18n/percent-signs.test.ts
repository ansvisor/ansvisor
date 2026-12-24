// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRANSLATED_LOCALES } from './locales';
import english from '../../messages/en.json';

/**
 * A value the app hands over already as a percent ("74%", formatted for the
 * reader's language) must not get a second sign from the translation:
 * Turkish "%{share}" read "%%74" (owner, 30 Nov 2026; earlier #2820). Where
 * the English text has no % sign at all, every placeholder in it arrives
 * whole, so no translation may put a % beside one.
 */

type Tree = { [key: string]: Tree | string | string[] };

function texts(tree: Tree | string | string[], path = ''): [string, string][] {
  if (typeof tree === 'string') return [[path, tree]];
  if (Array.isArray(tree)) return tree.map((t, i) => [`${path}.${i}`, t]);
  return Object.entries(tree).flatMap(([key, value]) =>
    texts(value, path ? `${path}.${key}` : key),
  );
}

/** A % right before or after a {placeholder} (a space or no-break space between allowed). */
const SIGN_BESIDE_PLACEHOLDER = /%[\s  ]?\{\w+\}|\{\w+\}[\s  ]?%/;

/**
 * A value formatted as a percent ({share, number, percent}) prints its own
 * sign in every language, before the number where that language puts it
 * (Turkish "%32"). Turkish "%{share, number, percent}" read "%%32" in Action
 * Center's drawer (10 Dec 2026). Full-width ％ counts too.
 */
const SIGN_BESIDE_PERCENT_FORMAT =
  /[%％]\s?\{\w+,\s*number,\s*(?:::)?percent[^{}]*\}|\{\w+,\s*number,\s*(?:::)?percent[^{}]*\}\s?[%％]/;

describe('percent signs in translations', () => {
  const englishTexts = new Map(texts(english as Tree));

  it.each(TRANSLATED_LOCALES.filter((l) => l !== 'en'))(
    '%s adds no % beside a value that already is a percent',
    (locale) => {
      const file = join(__dirname, '../../messages', `${locale}.json`);
      const translated = texts(JSON.parse(readFileSync(file, 'utf8')) as Tree);
      const doubled = translated
        .filter(([key, text]) => {
          const source = englishTexts.get(key);
          return (
            source !== undefined && !source.includes('%') && SIGN_BESIDE_PLACEHOLDER.test(text)
          );
        })
        .map(([key]) => key);
      expect(doubled).toEqual([]);
    },
  );

  it.each(TRANSLATED_LOCALES)('%s adds no % beside a value formatted as a percent', (locale) => {
    const file = join(__dirname, '../../messages', `${locale}.json`);
    const doubled = texts(JSON.parse(readFileSync(file, 'utf8')) as Tree)
      .filter(([, text]) => SIGN_BESIDE_PERCENT_FORMAT.test(text))
      .map(([key]) => key);
    expect(doubled).toEqual([]);
  });
});
