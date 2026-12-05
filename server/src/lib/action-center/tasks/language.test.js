import { describe, expect, it } from 'vitest';

import { TASK_LOCALES, taskLanguageName, taskLocale } from './language.js';

describe('taskLocale: a brand language as the locale its tasks are written in', () => {
  it('keeps a locale the app has', () => {
    for (const locale of TASK_LOCALES) expect(taskLocale(locale)).toBe(locale);
    expect(taskLocale('tr')).toBe('tr');
    expect(taskLocale('DE')).toBe('de');
  });

  it("maps a two-letter code to the app's regional locale, and a region to its language", () => {
    expect(taskLocale('pt')).toBe('pt-BR');
    expect(taskLocale('zh')).toBe('zh-CN');
    expect(taskLocale('pt-br')).toBe('pt-BR');
    expect(taskLocale('tr-TR')).toBe('tr');
    expect(taskLocale('en_GB')).toBe('en');
  });

  it("is English for none, or for a language the app doesn't have", () => {
    for (const value of [null, undefined, '', '  ', 'sv', 'hi', 'xx-YY', 42]) {
      expect(taskLocale(value)).toBe('en');
    }
  });

  it('names the language in English, for a model', () => {
    expect(taskLanguageName('tr')).toBe('Turkish');
    expect(taskLanguageName('pt')).toBe('Brazilian Portuguese');
    expect(taskLanguageName('zh')).toBe('Simplified Chinese');
    expect(taskLanguageName('sv')).toBe('English');
    expect(taskLanguageName(null)).toBe('English');
  });
});
