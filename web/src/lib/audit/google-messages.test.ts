// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import messages from '../../../messages/en.json';

/**
 * Google AI Overviews & AI Mode eligibility's copy in the messages
 * (auditGoogle) is the server's google-eligibility.json, word for word: the
 * server keeps the English for its findings, fixes (held to the copy-ready
 * rules there) and the Action Center's labels; the interface shows the
 * messages' copy, translated. Change one, change both. Every language has
 * every text, with the same values to fill in.
 */

type Tree = { [key: string]: Tree | string };

const server = JSON.parse(
  readFileSync(join(__dirname, '../../../../server/src/lib/audit/google-eligibility.json'), 'utf8'),
) as { title: string; checks: Tree; findings: Tree; fixes: Tree };

const flat = (tree: Tree, path = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${path}${key}`, value]] : flat(value, `${path}${key}.`),
  );

/** The values a text fills in: its {name} and {name, …} arguments. */
const argsOf = (text: string) =>
  [...text.matchAll(/\{(\w+)(?:\}|, *(?:select|plural|number))/g)].map((m) => m[1]).sort();

describe('auditGoogle messages', () => {
  it('hold the server’s copy of the group, as it words it', () => {
    const google = messages.auditGoogle as unknown as Tree;
    expect(google.title).toBe(server.title);
    expect(google.checks).toEqual(server.checks);
    expect(google.findings).toEqual(server.findings);
    expect(google.fixes).toEqual(server.fixes);
  });

  it('are in every language, each text with the values the English fills in', () => {
    const english = flat(messages.auditGoogle as unknown as Tree);
    for (const locale of LOCALES.filter((l) => l !== 'en')) {
      const file = JSON.parse(
        readFileSync(join(__dirname, `../../../messages/${locale}.json`), 'utf8'),
      ) as { auditGoogle: Tree };
      const translated = new Map(flat(file.auditGoogle));
      expect([...translated.keys()], locale).toEqual(english.map(([key]) => key));
      for (const [key, text] of english) {
        expect([...new Set(argsOf(translated.get(key) ?? ''))], `${locale} ${key}`).toEqual([
          ...new Set(argsOf(text)),
        ]);
      }
    }
  });
});
