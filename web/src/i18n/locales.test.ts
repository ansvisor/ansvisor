// @vitest-environment node
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HIDDEN_LOCALES,
  LOCALES,
  SELECTABLE_LOCALES,
  localeDirection,
  LOCALE_NAMES,
  PSEUDO_LOCALE,
  TRANSLATED_LOCALES,
  matchBrowserLocale,
  normalizeLocale,
} from './locales';
import { loadMessages, mergeMessages } from './messages';
import { pseudoLocalize } from './pseudo';
import english from '../../messages/en.json';

describe('the interface languages', () => {
  it('are English plus the twelve of the waves, each with its own name', () => {
    expect([...LOCALES]).toEqual([
      'en',
      'tr',
      'de',
      'fr',
      'es',
      'it',
      'pt-BR',
      'nl',
      'ja',
      'pl',
      'zh-CN',
      'ko',
      'ar',
    ]);
    expect(LOCALE_NAMES['zh-CN']).toBe('简体中文');
    expect(LOCALE_NAMES.ko).toBe('한국어');
    expect(LOCALE_NAMES.tr).toBe('Türkçe');
    expect(LOCALE_NAMES.de).toBe('Deutsch');
    expect(Object.keys(LOCALE_NAMES).sort()).toEqual([...LOCALES, PSEUDO_LOCALE].sort());
  });

  it('offer only languages that have a messages file, and have a file only for known languages', () => {
    const files = readdirSync(join(__dirname, '../../messages'))
      .filter((name) => name.endsWith('.json') && name !== 'glossary.json')
      .map((name) => name.replace(/\.json$/, ''))
      .sort();
    // A language is offered once its file is checked on screen; until then it
    // has a file but isn't listed (LOC-004).
    for (const locale of TRANSLATED_LOCALES) expect(files).toContain(locale);
    for (const file of files) expect(LOCALES as readonly string[]).toContain(file);
    // The test language is never a file.
    expect(files).not.toContain(PSEUDO_LOCALE);
  });

  it('read a code however it is cased', () => {
    expect(normalizeLocale('pt-br')).toBe('pt-BR');
    expect(normalizeLocale('EN-xa')).toBe('en-XA');
    expect(normalizeLocale('xx')).toBeNull();
    expect(normalizeLocale('')).toBeNull();
  });
});

describe('languages offered to customers', () => {
  it('are every selectable language, Arabic included', () => {
    expect([...TRANSLATED_LOCALES]).toEqual([...SELECTABLE_LOCALES]);
    expect(TRANSLATED_LOCALES).toContain('ar');
  });
});

describe('Arabic', () => {
  it('is known, right to left, and listed like the others', () => {
    expect(LOCALES).toContain('ar');
    expect(HIDDEN_LOCALES).toEqual([]);
    expect(SELECTABLE_LOCALES).toContain('ar');
    expect(localeDirection('ar')).toBe('rtl');
    expect(localeDirection('en')).toBe('ltr');
    expect(localeDirection('zh-CN')).toBe('ltr');
  });
});

describe('matching the browser’s language', () => {
  const offered = ['en', 'de', 'pt-BR', 'tr'] as const;
  it('takes the first language in the header’s own order that we have', () => {
    expect(matchBrowserLocale('fr-FR,de;q=0.8,en;q=0.5', offered)).toBe('de');
    expect(matchBrowserLocale('en;q=0.4, tr;q=0.9', offered)).toBe('tr');
  });
  it('matches a region to its language, and an exact region first', () => {
    expect(matchBrowserLocale('de-AT', offered)).toBe('de');
    expect(matchBrowserLocale('pt-PT', offered)).toBe('pt-BR');
    expect(matchBrowserLocale('pt-BR', offered)).toBe('pt-BR');
  });
  it('gives null for a language we lack, a refused one or no header', () => {
    expect(matchBrowserLocale('fr,ja', offered)).toBeNull();
    expect(matchBrowserLocale('de;q=0', offered)).toBeNull();
    expect(matchBrowserLocale('*', offered)).toBeNull();
    expect(matchBrowserLocale(null, offered)).toBeNull();
  });
});

describe('messages, with English as the fallback', () => {
  it('lays a language over English: its own words, and every English key, never a raw key', async () => {
    const keysOf = (tree: unknown, prefix = ''): string[] =>
      tree && typeof tree === 'object'
        ? Object.entries(tree).flatMap(([k, v]) => keysOf(v, `${prefix}${k}.`))
        : [prefix];
    const german = await loadMessages('de');
    expect(german).not.toEqual(english);
    expect(keysOf(german)).toEqual(keysOf(english));
  });

  it('keeps English where a language lacks a key, or has it empty', () => {
    const base = { a: { x: 'One', y: 'Two' }, b: 'Three', c: { z: 'Four' } };
    const over = { a: { x: 'Eins' }, b: '', extra: 'gone', c: 'not a tree' };
    expect(mergeMessages(base, over)).toEqual({
      a: { x: 'Eins', y: 'Two' },
      b: 'Three',
      c: { z: 'Four' },
    });
    expect(mergeMessages(base, null)).toEqual(base);
  });

  describe('a list (read with t.raw)', () => {
    const base = { steps: ['Open it', 'Add it', 'Save'], title: 'Steps' };

    it("takes the language's list when it translates every item", () => {
      expect(
        mergeMessages(base, { steps: ['Açın', 'Ekleyin', 'Kaydedin'], title: 'Adımlar' }),
      ).toEqual({ steps: ['Açın', 'Ekleyin', 'Kaydedin'], title: 'Adımlar' });
    });

    it('keeps the English list whole when the lengths differ', () => {
      expect(mergeMessages(base, { steps: ['Açın', 'Ekleyin'] }).steps).toEqual(base.steps);
      expect(
        mergeMessages(base, { steps: ['Açın', 'Ekleyin', 'Kaydedin', 'Bitti'] }).steps,
      ).toEqual(base.steps);
    });

    it('keeps the English list whole when an item is not a text, or empty', () => {
      for (const odd of [
        ['Açın', 2, 'Kaydedin'],
        ['Açın', '', 'Kaydedin'],
        ['Açın', null, 'Kaydedin'],
      ])
        expect(mergeMessages(base, { steps: odd }).steps).toEqual(base.steps);
    });

    it('keeps English where the language has a text or a tree instead of a list, and the reverse', () => {
      expect(mergeMessages(base, { steps: 'Açın', title: ['Adımlar'] })).toEqual(base);
      expect(mergeMessages(base, { steps: { 0: 'Açın', 1: 'Ekleyin', 2: 'Kaydedin' } })).toEqual(
        base,
      );
    });

    it('still merges nested trees around and above a list', () => {
      const nested = { a: { b: { list: ['One', 'Two'], text: 'Three' }, c: 'Four' } };
      expect(mergeMessages(nested, { a: { b: { list: ['Bir', 'İki'] }, c: 'Dört' } })).toEqual({
        a: { b: { list: ['Bir', 'İki'], text: 'Three' }, c: 'Dört' },
      });
    });
  });

  it("gives each language's lists from its own file wherever the file has them whole", async () => {
    const listsOf = (tree: unknown, prefix = ''): [string, unknown[]][] =>
      Array.isArray(tree)
        ? [[prefix, tree]]
        : tree && typeof tree === 'object'
          ? Object.entries(tree).flatMap(([k, v]) => listsOf(v, prefix ? `${prefix}.${k}` : k))
          : [];
    const englishLists = new Map(listsOf(english));
    expect(englishLists.size).toBeGreaterThan(0);
    for (const locale of TRANSLATED_LOCALES.filter((code) => code !== 'en')) {
      const own = new Map(listsOf((await import(`../../messages/${locale}.json`)).default));
      const loaded = listsOf(await loadMessages(locale));
      expect(loaded.map(([path]) => path)).toEqual([...englishLists.keys()]);
      for (const [path, list] of loaded) {
        const source = englishLists.get(path)!;
        const mine = own.get(path);
        const whole =
          mine?.length === source.length &&
          mine.every((item) => typeof item === 'string' && item !== '');
        expect(list, `${locale} ${path}`).toEqual(whole ? mine : source);
      }
    }
  });

  it('reads a real list in Turkish: the Netlify log drain steps', async () => {
    const turkish = (await loadMessages('tr')) as unknown as typeof english;
    const steps = turkish.traffic.bots.steps.netlify_log_drain;
    expect(steps).toHaveLength(english.traffic.bots.steps.netlify_log_drain.length);
    expect(steps[0]).toContain("Netlify'da");
    expect(steps).not.toEqual(english.traffic.bots.steps.netlify_log_drain);
  });

  it('makes the test language from English at runtime', async () => {
    const pseudo = (await loadMessages(PSEUDO_LOCALE)) as unknown as typeof english;
    expect(pseudo).toEqual(pseudoLocalize(english));
    expect(pseudo.accountMenu.signOut).toMatch(/^\[!! .* !!\]$/);
    expect(pseudo.accountMenu.signOut).not.toBe(english.accountMenu.signOut);
  });
});
