// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import messages from '../../../messages/en.json';

/**
 * The agent readiness level's copy (auditReadiness): the server answers codes
 * (agent-readiness.json) and the messages word them. Every code has its words,
 * every failing or warning one a fix, in every language with the same values.
 */

type Tree = { [key: string]: Tree | string };

const server = JSON.parse(
  readFileSync(join(__dirname, '../../../../server/src/lib/audit/agent-readiness.json'), 'utf8'),
) as { levels: Record<string, string[]>; codes: Record<string, 'pass' | 'warn' | 'fail' | 'na'> };

const flat = (tree: Tree, path = ''): [string, string][] =>
  Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${path}${key}`, value]] : flat(value, `${path}${key}.`),
  );

/** The values a text fills in: its {name} and {name, …} arguments. */
const argsOf = (text: string) => [
  ...new Set([...text.matchAll(/\{(\w+)(?:\}|, *(?:select|plural|number))/g)].map((m) => m[1])),
];

describe('auditReadiness messages', () => {
  const codes = messages.auditReadiness.codes as Record<string, { title: string; fix?: string }>;

  it('word every code the server answers, and nothing else', () => {
    // Said once for a level, as a count (auditReadiness.notChecked).
    const worded = Object.keys(server.codes).filter((code) => code !== 'not_checked');
    expect(Object.keys(codes).sort()).toEqual(worded.sort());
  });

  it('give every failing or warning code a fix, and no other', () => {
    for (const [code, copy] of Object.entries(codes)) {
      const status = server.codes[code];
      expect(Boolean(copy.fix), code).toBe(status === 'fail' || status === 'warn');
    }
  });

  it('name every level', () => {
    expect(Object.keys(messages.auditReadiness.levels)).toEqual(Object.keys(server.levels));
  });

  it('are in every language, each text with the values the English fills in', () => {
    const english = flat(messages.auditReadiness as unknown as Tree);
    for (const locale of LOCALES.filter((l) => l !== 'en')) {
      const file = JSON.parse(
        readFileSync(join(__dirname, `../../../messages/${locale}.json`), 'utf8'),
      ) as { auditReadiness: Tree };
      const translated = new Map(flat(file.auditReadiness));
      expect([...translated.keys()], locale).toEqual(english.map(([key]) => key));
      for (const [key, text] of english) {
        expect(argsOf(translated.get(key) ?? '').sort(), `${locale} ${key}`).toEqual(
          argsOf(text).sort(),
        );
      }
    }
  });
});
