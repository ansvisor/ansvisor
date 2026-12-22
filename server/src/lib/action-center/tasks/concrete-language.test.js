import { describe, expect, it, vi } from 'vitest';

// loadDefinitions reaches sources.js, which imports the admin client.
vi.mock('../../../config/supabase.js', () => ({ default: { from: vi.fn(), rpc: vi.fn() } }));

import { CONCRETE_TASKS, concreteTask } from './concrete.js';
import { COPY } from './concrete-copy/index.js';
import { TASK_LOCALES } from './language.js';
import { planTasks } from './plan.js';

/**
 * Concrete tasks in the brand's language (brands.language): the same facts,
 * written in Turkish, German, Polish…; English as it always was, and for a
 * language the app doesn't have.
 */

const facts = (over = {}) => ({
  prompt: 'best running shoes for flat feet',
  more: 11,
  competitor: 'Acme',
  rivalPage: null,
  platforms: ['ChatGPT', 'Gemini'],
  page: null,
  topic: null,
  domains: [],
  creates: false,
  work: null,
  ...over,
});

/** Every value a template fills in. */
const placeholders = (value) =>
  [
    ...new Set(
      (typeof value === 'object' ? Object.values(value).join(' ') : value).match(/\{\w+\}/g) ?? [],
    ),
  ].sort();

describe('concrete tasks in the brand language', () => {
  it('writes a task in Turkish, the quoted prompt never taking a suffix', () => {
    expect(concreteTask('map_prompts_to_content', facts(), 'tr')).toEqual({
      title:
        '“best running shoes for flat feet” ve ilgili 11 Prompt için yanıt verecek sayfayı seçin',
      where: '“best running shoes for flat feet” ve ilgili 11 Prompt',
      how: [
        'Sitenizde “best running shoes for flat feet” ile ilgili sayfaları arayın',
        'Soruya en yakın olanı seçin ya da hiçbirinin uymadığını not edin',
      ],
      doneWhen:
        '“best running shoes for flat feet” için yanıt verecek bir sayfa seçildi ya da yeni bir sayfa gerektiği belirlendi.',
    });

    const visibility = concreteTask('analyze_competitor_visibility', facts(), 'tr');
    expect(visibility.title).toBe(
      '“best running shoes for flat feet” ve ilgili 11 Prompt için Acme markasının sizden önce anıldığı yanıtları görün',
    );
    // The platforms, joined with "ve", where the answers are.
    expect(visibility.where).toBe(
      '“best running shoes for flat feet” için AI yanıtları (ChatGPT ve Gemini)',
    );
  });

  it('writes a task in German, with its quotation marks and plural', () => {
    const task = concreteTask(
      'optimize_content',
      facts({ more: 1, page: 'https://example.com/shoes/flat-feet/' }),
      'de',
    );
    expect(task.title).toBe(
      '/shoes/flat-feet aktualisieren, um „best running shoes for flat feet“ und 1 verwandter Prompt zu beantworten',
    );
    expect(task.where).toBe('https://example.com/shoes/flat-feet/');
    expect(task.how).toEqual([
      'Im ersten Absatz der Seite eine direkte Antwort auf „best running shoes for flat feet“ geben',
      'Die Fakten, die zitierte Seiten nennen und Ihrer fehlen, als kurze FAQ ergänzen',
      'Klar sagen, wie Sie im Vergleich zu Acme abschneiden',
      'Die Änderung veröffentlichen',
    ]);
    expect(task.doneWhen).toBe(
      '/shoes/flat-feet beantwortet „best running shoes for flat feet“ im ersten Absatz, und die Änderung ist live.',
    );
  });

  it("uses each locale's plural forms for the related prompts", () => {
    const title = (more) => concreteTask('map_prompts_to_content', facts({ more }), 'pl').title;
    expect(title(1)).toContain('i 1 powiązany Prompt');
    expect(title(3)).toContain('i 3 powiązane Prompty');
    expect(title(11)).toContain('i 11 powiązanych Promptów');
  });

  it('keeps English as it was, and writes English for a language the app lacks', () => {
    const english = concreteTask('map_prompts_to_content', facts());
    expect(english.title).toBe(
      'Pick the page that should answer “best running shoes for flat feet” and 11 related prompts',
    );
    for (const language of ['en', null, undefined, 'sv', 'xx']) {
      expect(concreteTask('map_prompts_to_content', facts(), language)).toEqual(english);
    }
  });

  it('writes every task in every locale, with no value left unfilled', () => {
    const many = [
      facts(),
      facts({ more: 0, platforms: [], page: 'https://example.com/a', domains: ['x.com', 'y.com'] }),
      facts({
        prompt: null,
        more: 0,
        topic: 'Running',
        work: 'Flat feet guide',
        rivalPage: 'https://acme.com/r',
      }),
    ];
    for (const locale of TASK_LOCALES) {
      for (const key of CONCRETE_TASKS) {
        for (const f of many) {
          const task = concreteTask(key, f, locale);
          if (!task) continue;
          const text = [task.title, task.where, ...task.how, task.doneWhen].join('\n');
          expect(text, `${locale} ${key}`).not.toMatch(/\{\w+\}/);
        }
      }
    }
  });

  it('has every English string in every locale, filling in the same values', () => {
    for (const locale of TASK_LOCALES) {
      const words = COPY[locale];
      expect(Object.keys(words).sort(), locale).toEqual(Object.keys(COPY.en).sort());
      for (const [key, value] of Object.entries(words)) {
        expect(placeholders(value), `${locale} ${key}`).toEqual(placeholders(COPY.en[key]));
      }
    }
  });

  it("plans an action's tasks in the language it is given", () => {
    const definition = { id: 'test', tasks: ['map_prompts_to_content'] };
    const payload = { leadPrompt: { text: 'best running shoes for flat feet' } };
    const sources = new Set(['tracking']);
    const [turkish] = planTasks(definition, { sources, payload, language: 'tr' });
    expect(turkish.title).toBe(
      '“best running shoes for flat feet” için yanıt verecek sayfayı seçin',
    );
    const [english] = planTasks(definition, { sources, payload });
    expect(english.title).toBe(
      'Pick the page that should answer “best running shoes for flat feet”',
    );
  });
});
