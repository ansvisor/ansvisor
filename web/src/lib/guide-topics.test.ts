import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json';
import { TRANSLATED_LOCALES } from '@/i18n/locales';
import { GUIDE_NAMES, GUIDE_TOPICS, topicsFor, topicsOf } from './guide-topics';

const topics = topicsOf(Object.keys(GUIDE_TOPICS)).map(({ topic }) => topic);

describe('the Guide’s topics', () => {
  it('leaves out sending to clients where it isn’t offered', () => {
    const left = topicsFor(topics, false).map((topic) => topic.id);
    expect(topics.map((topic) => topic.id).filter((id) => !left.includes(id))).toEqual([
      'mInboxOutside',
      'mJobOutside',
      'mNotClient',
    ]);
    expect(topicsFor(topics, true)).toEqual(topics);
  });

  it('have words for each step and no more, and no id twice', () => {
    const words = en.guide.topics as Record<string, Record<string, string>>;
    expect(Object.keys(words).sort()).toEqual(topics.map((topic) => topic.id).sort());
    for (const { id, steps } of topics) {
      expect(Object.keys(words[id]), id).toEqual([
        'title',
        ...Array.from({ length: steps }, (_, i) => `s${i + 1}`),
        'why',
      ]);
    }
  });

  it.each(TRANSLATED_LOCALES)(
    'read whole in %s, with the names its screens use',
    async (locale) => {
      const { default: messages } = (await import(`../../messages/${locale}.json`)) as {
        default: typeof en;
      };
      const problems: string[] = [];
      const t = createTranslator({
        locale,
        messages,
        onError: (error) => problems.push(error.message),
      }) as unknown as {
        (key: string): string;
        markup: (key: string, values: Record<string, unknown>) => string;
      };
      const names = Object.fromEntries(
        Object.entries(GUIDE_NAMES).map(([name, key]) => [name, t(key)]),
      );
      for (const { id, steps } of topics) {
        for (const part of [
          'title',
          ...Array.from({ length: steps }, (_, i) => `s${i + 1}`),
          'why',
        ]) {
          const text = t.markup(`guide.topics.${id}.${part}`, {
            ...names,
            b: (chunks: string) => chunks,
          });
          expect(text, `${id}.${part}`).not.toMatch(/[{}<>]|guide\.topics/);
        }
      }
      expect(problems).toEqual([]);
    },
  );
});
