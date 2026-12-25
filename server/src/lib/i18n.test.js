import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * E-mail words in each person's language (LOC-008): English is the master
 * file; another language's file overlays it, and any key it lacks (or any
 * language with no file) reads English, never a raw key.
 */

const db = vi.hoisted(() => ({ rows: [], error: null, emails: {} }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({
        in: async (_col, ids) =>
          db.error
            ? { data: null, error: db.error }
            : { data: db.rows.filter((row) => ids.includes(row.id)), error: null },
        // A workspace's members with a language set (uiLanguagesOfAddresses).
        eq: (_col, orgId) => ({
          not: async () =>
            db.error
              ? { data: null, error: db.error }
              : {
                  data: db.rows.filter((row) => row.org === orgId && row.ui_language != null),
                  error: null,
                },
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async (id) => ({
          data: { user: db.emails[id] ? { email: db.emails[id] } : null },
        }),
      },
    },
  },
}));
vi.mock('./logger.js', () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const {
  DEFAULT_LOCALE,
  addressesByLanguage,
  forgetMessages,
  formatNumberIn,
  formatPercentIn,
  formatLocale,
  formatMessage,
  mergeMessages,
  resolveLocale,
  translate,
  uiLanguageOf,
  uiLanguagesOf,
} = await import('./i18n.js');

const messagesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../messages');
const written = [];
/**
 * A throwaway language file in this test file's own copy of the folder. The
 * language's real file, where there is one, is put back after the test.
 */
function addLanguage(code, tree) {
  const file = path.join(process.env.ANSVISOR_TEST_MESSAGES_DIR, `${code}.json`);
  const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  fs.writeFileSync(file, JSON.stringify(tree));
  written.push({ file, before });
  forgetMessages();
}

beforeEach(() => {
  db.rows = [];
  db.error = null;
  db.emails = {};
  forgetMessages();
});
afterEach(() => {
  for (const { file, before } of written.splice(0).reverse()) {
    if (before == null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, before);
  }
  forgetMessages();
});

describe('formatMessage', () => {
  it('picks a select branch by its value, else other, with placeholders inside', () => {
    const text = '({direction, select, up {up from {before}} other {down from {before}}})';
    expect(formatMessage(text, { direction: 'up', before: 11 })).toBe('(up from 11)');
    expect(formatMessage(text, { direction: 'down', before: 11 })).toBe('(down from 11)');
    expect(formatMessage(text, { before: 11 })).toBe('(down from 11)');
  });

  it('fills placeholders and leaves unknown ones as written', () => {
    expect(formatMessage('Hi {name}, {other}', { name: 'Ana' })).toBe('Hi Ana, {other}');
  });

  it('chooses a plural branch by the count, with # as the number', () => {
    const text = '{n, plural, one {# page} other {# pages}} audited';
    expect(formatMessage(text, { n: 1 })).toBe('1 page audited');
    expect(formatMessage(text, { n: 25 })).toBe('25 pages audited');
    expect(formatMessage('{n, plural, =0 {none} other {# left}}', { n: 0 })).toBe('none');
  });

  it('keeps an apostrophe inside a branch and fills a placeholder in it', () => {
    expect(
      formatMessage("{n, plural, one {# page couldn't} other {# pages couldn't}} for {who}", {
        n: 2,
        who: 'Acme',
      }),
    ).toBe("2 pages couldn't for Acme");
  });
});

describe('languages', () => {
  it('resolves a stored code to a file, else its language, else English', () => {
    addLanguage('pt-BR', {});
    addLanguage('de', {});
    expect(resolveLocale('pt-br')).toBe('pt-BR');
    expect(resolveLocale('de-AT')).toBe('de');
    expect(resolveLocale('xx')).toBe(DEFAULT_LOCALE);
    // The staff test language and nothing set are English.
    expect(resolveLocale('en-XA')).toBe(DEFAULT_LOCALE);
    expect(resolveLocale(null)).toBe(DEFAULT_LOCALE);
  });

  it('uses the language file where it has the text, and English where it has none', () => {
    addLanguage('de', { firstResults: { title: 'Ihre ersten Ergebnisse sind da' } });
    expect(translate('de', 'firstResults.title')).toBe('Ihre ersten Ergebnisse sind da');
    expect(translate('de', 'firstResults.button')).toBe('See your results');
    // A language with no file at all reads English too.
    expect(translate('sv', 'firstResults.button')).toBe('See your results');
  });

  it('gives the key itself for a key that does not exist', () => {
    expect(translate('en', 'nope.missing')).toBe('nope.missing');
  });

  it('merges only strings: an empty translation keeps English', () => {
    expect(mergeMessages({ a: 'x', b: { c: 'y' } }, { a: '', b: { c: 'z' }, gone: 'q' })).toEqual({
      a: 'x',
      b: { c: 'z' },
    });
  });

  it('takes a translated list only whole: as many items, each a non-empty string', () => {
    const base = { ok: ['One', 'Two'], short: ['One', 'Two'], blank: ['One', 'Two'], odd: ['One'] };
    expect(
      mergeMessages(base, { ok: ['Bir', 'İki'], short: ['Bir'], blank: ['Bir', ''], odd: [1] }),
    ).toEqual({ ok: ['Bir', 'İki'], short: ['One', 'Two'], blank: ['One', 'Two'], odd: ['One'] });
  });

  it('formats numbers and dates by language, English staying en-US', () => {
    addLanguage('de', {});
    expect(formatLocale('en')).toBe('en-US');
    expect(formatLocale('de')).toBe('de');
  });

  it('formats a plural in the language of the file (Intl plural rules)', () => {
    addLanguage('pl', {
      autoAudit: { summary: '{pages, plural, one {# strona} few {# strony} other {# stron}}' },
    });
    expect(translate('pl', 'autoAudit.summary', { pages: 1, issues: 0 })).toBe('1 strona');
    expect(translate('pl', 'autoAudit.summary', { pages: 3, issues: 0 })).toBe('3 strony');
    expect(translate('pl', 'autoAudit.summary', { pages: 5, issues: 0 })).toBe('5 stron');
  });
});

describe('uiLanguagesOf', () => {
  it("reads each person's own language, English when none is set", async () => {
    addLanguage('de', {});
    db.rows = [
      { id: 'u1', ui_language: 'de' },
      { id: 'u2', ui_language: null },
    ];
    const map = await uiLanguagesOf(['u1', 'u2', 'u3']);
    expect([...map]).toEqual([
      ['u1', 'de'],
      ['u2', 'en'],
      ['u3', 'en'],
    ]);
    expect(await uiLanguageOf('u1')).toBe('de');
  });

  it('never holds an e-mail back: a failed read is English', async () => {
    db.error = { message: 'down' };
    expect([...(await uiLanguagesOf(['u1']))]).toEqual([['u1', 'en']]);
  });
});

describe('addressesByLanguage', () => {
  it('groups a list of addresses by the language of the member each one is', async () => {
    addLanguage('de', {});
    db.rows = [
      { id: 'u1', org: 'org-1', ui_language: 'de' },
      { id: 'u2', org: 'org-1', ui_language: 'en' },
      { id: 'u9', org: 'org-2', ui_language: 'de' },
    ];
    db.emails = { u1: 'Ana@Acme.test', u2: 'bo@acme.test', u9: 'cy@other.test' };
    expect(
      await addressesByLanguage('org-1', [
        'ana@acme.test',
        'bo@acme.test',
        'client@else.test',
        'cy@other.test',
      ]),
    ).toEqual([
      ['de', ['ana@acme.test']],
      ['en', ['bo@acme.test', 'client@else.test', 'cy@other.test']],
    ]);
  });

  it('sends everything in English when the languages cannot be read', async () => {
    db.error = { message: 'down' };
    expect(await addressesByLanguage('org-1', ['a@acme.test', 'b@acme.test'])).toEqual([
      ['en', ['a@acme.test', 'b@acme.test']],
    ]);
  });
});

describe('number formats', () => {
  it('writes numbers and percentages as the language does, English as before', () => {
    addLanguage('de', {});
    expect(formatNumberIn('en', 1234.5)).toBe('1,234.5');
    expect(formatNumberIn('de', 1234.5)).toBe('1.234,5');
    expect(formatPercentIn('en', 12.5)).toBe('12.5%');
    expect(formatPercentIn('de', 12.5)).toBe('12,5 %');
  });
});

/** A `{name}` or `{name, …}`, but not a plural branch's body ("one {its}"). */
const PLACEHOLDER = /(?<!(?:=\d+|\b(?:zero|one|two|few|many|other))\s*)\{(\w+)[,}]/g;

describe('the files', () => {
  it('every language file has only keys that English has, and the same placeholders', () => {
    const english = JSON.parse(fs.readFileSync(path.join(messagesDir, 'en.json'), 'utf8'));
    const flat = (tree, prefix = '') =>
      Object.entries(tree).flatMap(([key, value]) =>
        typeof value === 'string' ? [[`${prefix}${key}`, value]] : flat(value, `${prefix}${key}.`),
      );
    // The same placeholders, each used as often as the sentence needs.
    const names = (text) => [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))].sort();
    const master = new Map(flat(english));
    for (const name of fs.readdirSync(messagesDir).filter((n) => n.endsWith('.json'))) {
      if (name === 'en.json') continue;
      const tree = JSON.parse(fs.readFileSync(path.join(messagesDir, name), 'utf8'));
      for (const [key, text] of flat(tree)) {
        expect(master.has(key), `${name}: ${key}`).toBe(true);
        expect(names(text), `${name}: ${key}`).toEqual(names(master.get(key)));
      }
    }
  });

  /** Each `{count, plural, …}` of a text: its variable and its branches' selectors. */
  const pluralsOf = (text) => {
    const out = [];
    for (const match of text.matchAll(/\{\s*(\w+)\s*,\s*plural\s*,/g)) {
      const selectors = [];
      let i = match.index + match[0].length;
      for (;;) {
        const head = /^\s*(=\d+|\w+)\s*\{/.exec(text.slice(i));
        if (!head) break;
        selectors.push(head[1]);
        let depth = 0;
        let j = i + head[0].length - 1;
        for (; j < text.length; j += 1) {
          if (text[j] === '{') depth += 1;
          else if (text[j] === '}' && (depth -= 1) === 0) break;
        }
        i = j + 1;
      }
      out.push({ name: match[1], selectors });
    }
    return out;
  };

  it("words every plural with its language's own categories (Intl.PluralRules), and an other", () => {
    const english = new Map(
      flatten(JSON.parse(fs.readFileSync(path.join(messagesDir, 'en.json'), 'utf8'))),
    );
    for (const name of fs.readdirSync(messagesDir).filter((n) => n.endsWith('.json'))) {
      const code = name.slice(0, -'.json'.length);
      const categories = new Intl.PluralRules(formatLocale(code)).resolvedOptions()
        .pluralCategories;
      const tree = JSON.parse(fs.readFileSync(path.join(messagesDir, name), 'utf8'));
      for (const [key, text] of flatten(tree)) {
        const master = pluralsOf(english.get(key));
        const plurals = pluralsOf(text);
        const variables = (list) => [...new Set(list.map((p) => p.name))].sort();
        expect(variables(plurals), `${name}: ${key}`).toEqual(variables(master));
        for (const { name: variable, selectors } of plurals) {
          expect(selectors, `${name}: ${key}`).toContain('other');
          for (const selector of selectors) {
            if (!selector.startsWith('=')) {
              expect(categories, `${name}: ${key} (${selector})`).toContain(selector);
            }
          }
          // Where English words this count ("one"), so does the language, in each of its forms.
          if (master.some((p) => p.name === variable && p.selectors.includes('one'))) {
            for (const category of categories) {
              expect(selectors, `${name}: ${key} (${category})`).toContain(category);
            }
          }
        }
      }
    }
  });

  it('formats every text of every language with any count, leaving no ICU behind', () => {
    for (const name of fs.readdirSync(messagesDir).filter((n) => n.endsWith('.json'))) {
      const code = name.slice(0, -'.json'.length);
      const tree = JSON.parse(fs.readFileSync(path.join(messagesDir, name), 'utf8'));
      for (const [key, text] of flatten(tree)) {
        const values = Object.fromEntries([...text.matchAll(PLACEHOLDER)].map((m) => [m[1], 'X']));
        for (const count of [0, 1, 2, 3, 5, 11, 22, 101]) {
          for (const { name: variable } of pluralsOf(text)) values[variable] = count;
          const out = formatMessage(text, values, code);
          expect(out, `${name}: ${key}`).not.toMatch(/[{}]|\bplural\b/);
          expect(out.trim(), `${name}: ${key}`).not.toBe('');
        }
      }
    }
  });
});

/** A message tree's texts as [dotted key, text]. */
function flatten(tree, prefix = '') {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${prefix}${key}`, value]]
      : Array.isArray(value)
        ? value.map((item, i) => [`${prefix}${key}.${i}`, item])
        : flatten(value, `${prefix}${key}.`),
  );
}
