import fs from 'node:fs';
import path from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';

/**
 * Action titles, their priority reasons and their story read as sentences in
 * every language: a counted noun ("2 topics") is never followed by the same
 * noun again ("2 konu konusunu", "3 sayfa sayfasına"). Every template that
 * takes a target or a subject is rendered with each noun it can get, at a
 * few counts, and the word after the noun is checked.
 */

const DIR = path.join(__dirname, '../../../messages');
const LOCALES = fs
  .readdirSync(DIR)
  .filter((file) => file.endsWith('.json') && file !== 'glossary.json')
  .map((file) => file.replace(/\.json$/, ''));

// Written without spaces between words: the noun is the filler's last two characters.
const NO_SPACE = new Set(['ja', 'zh-CN']);
const LABEL = 'Acme';
const WORD_BREAK = /[\s,.:;!?()"“”«»„'’]+/u;

type Messages = Record<string, unknown>;
type Values = Record<string, string | number>;

function load(locale: string): Messages {
  return JSON.parse(fs.readFileSync(path.join(DIR, `${locale}.json`), 'utf8')) as Messages;
}

function at(messages: Messages, keys: string): Record<string, unknown> {
  return keys
    .split('.')
    .reduce<
      Record<string, unknown>
    >((node, key) => (node?.[key] ?? {}) as Record<string, unknown>, messages);
}

/** Whether the words right after `filler` in `text` repeat one of its nouns. */
function repeats(text: string, filler: string, locale: string): boolean {
  const index = text.indexOf(filler);
  if (index < 0 || !filler.trim()) return false;
  const after = text
    .slice(index + filler.length)
    .trimStart()
    .toLocaleLowerCase(locale);
  const lower = filler.toLocaleLowerCase(locale).replace(LABEL.toLocaleLowerCase(locale), '');
  if (NO_SPACE.has(locale)) {
    const tail = [...lower.replace(/[\s\d#≥“”"'’]+$/u, '')].slice(-2).join('');
    return tail.length === 2 && after.startsWith(tail);
  }
  const next = after.split(WORD_BREAK)[0] ?? '';
  return lower
    .split(WORD_BREAK)
    .filter((word) => [...word].length >= 3 && !/^[\d.,≥%]+$/u.test(word))
    .some((word) => {
      const letters = [...word];
      return next.startsWith(letters.slice(0, Math.max(3, letters.length - 1)).join(''));
    });
}

function translator(locale: string, messages: Messages, namespace: string) {
  const errors: string[] = [];
  const t = createTranslator({
    locale,
    messages,
    namespace: namespace as never,
    onError: (error) => errors.push(error.message),
    getMessageFallback: () => '',
  }) as unknown as (key: string, values?: Values) => string;
  return { t, errors };
}

/** The values a story or reason template may ask for, besides its subject. */
const STORY_VALUES: Values = {
  domain: '',
  platforms: '',
  when: '',
  fromTo: '',
  issues: '',
  competitor: 'Globex',
  named: 'yes',
  competitors: 1,
  date: '1/5',
  hasFrom: 'no',
  from: '',
  hasVisits: 'yes',
  before: '120',
  now: '80',
  article: 'a',
  points: 5,
  hasRate: 'yes',
  target: '40',
};

describe('action title grammar', () => {
  it.each(LOCALES)('%s: an action title never repeats its counted target', (locale) => {
    const messages = load(locale);
    const texts = at(messages, 'actionCenter.actionTexts');
    const targets = Object.keys((texts.targets ?? {}) as Record<string, unknown>);
    const { t, errors } = translator(locale, messages, 'actionCenter.actionTexts');
    const bad: string[] = [];
    for (const [kind, keys] of Object.entries(texts)) {
      if (kind === 'targets' || typeof keys !== 'object' || !keys) continue;
      for (const [key, template] of Object.entries(keys as Record<string, unknown>)) {
        if (typeof template !== 'string' || !template.includes('{targets}')) continue;
        for (const entity of targets) {
          for (const count of [1, 2, 5]) {
            const filler = t(`targets.${entity}`, { count });
            const title = t(`${kind}.${key}`, { targets: filler });
            if (repeats(title, filler, locale)) bad.push(`${kind}.${key} [${entity}]: ${title}`);
          }
        }
      }
    }
    expect(errors).toEqual([]);
    expect(bad).toEqual([]);
  });

  it.each(LOCALES)('%s: a priority reason never repeats its counted subject', (locale) => {
    const messages = load(locale);
    const reason = at(messages, 'actionCenter.actionsPage.priority.reason');
    const { t, errors } = translator(locale, messages, 'actionCenter.actionsPage.priority.reason');
    const bad: string[] = [];
    for (const entity of Object.keys((reason.subject ?? {}) as Record<string, unknown>)) {
      for (const count of [1, 3]) {
        const subject = t(`subject.${entity}`, { count, demand: '' });
        for (const key of Object.keys((reason.change ?? {}) as Record<string, unknown>)) {
          const text = t(`change.${key}`, { ...STORY_VALUES, subject });
          if (repeats(text, subject, locale)) bad.push(`change.${key} [${entity}]: ${text}`);
        }
      }
    }
    expect(errors).toEqual([]);
    expect(bad).toEqual([]);
  });

  it.each(LOCALES)('%s: an action story never repeats its subject', (locale) => {
    const messages = load(locale);
    const story = at(messages, 'actionCenter.actionsPage.drawer.story');
    const { t, errors } = translator(locale, messages, 'actionCenter.actionsPage.drawer.story');
    // Every way the story names what it is about (story.ts): counted, or by its label.
    const subjects: { entity: string; count: number; text: string }[] = [
      { entity: 'prompts', count: 1, text: t('subject.prompt', { label: LABEL }) },
      { entity: 'prompts', count: 3, text: t('subject.prompts', { count: 3 }) },
      { entity: 'pages', count: 1, text: t('subject.page', { label: LABEL }) },
      { entity: 'pages', count: 3, text: t('subject.pages', { count: 3 }) },
      { entity: 'topics', count: 2, text: t('subject.topic', { label: LABEL }) },
      { entity: 'topics', count: 2, text: t('subject.topics', { count: 3 }) },
      { entity: 'sources', count: 3, text: t('subject.sources', { count: 3 }) },
    ];
    const bad: string[] = [];
    for (const section of ['why', 'goal'] as const) {
      for (const key of Object.keys((story[section] ?? {}) as Record<string, unknown>)) {
        for (const { entity, count, text } of subjects) {
          const sentence = t(`${section}.${key}`, {
            ...STORY_VALUES,
            entity,
            count,
            subject: text,
            scope: text,
          });
          if (repeats(sentence, text, locale))
            bad.push(`${section}.${key} [${entity}]: ${sentence}`);
        }
      }
    }
    expect(errors).toEqual([]);
    expect(bad).toEqual([]);
  });
});
