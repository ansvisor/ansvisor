// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { FUNNEL_STAGES } from '@/lib/funnel-stages';
import { MAX_PROMPT_LENGTH, MAX_TOPIC_LENGTH } from '@/lib/prompt-import';
import {
  LIBRARY_STAGES,
  MAX_CATEGORY_LENGTH,
  buildLibrary,
  fillLibrarySet,
  fillPlaceholders,
  libraryImportRows,
  libraryProblems,
  loadPromptLibrary,
  placeholdersIn,
  unknownPlaceholders,
  type LibraryFile,
  type LibrarySet,
} from './library';

/**
 * The open prompt library (#3532): every file in /prompts/library keeps the
 * schema beside it, names no prompt twice and uses only the placeholders the
 * app fills; library.json, which the app reads, is in step with the files.
 */

const REPO = path.resolve(__dirname, '../../../..');
const LIBRARY = path.join(REPO, 'prompts/library');

const schema = JSON.parse(readFileSync(path.join(LIBRARY, 'schema.json'), 'utf8'));
const validate = new Ajv2020({ allErrors: true }).compile(schema);

function libraryFiles(): { id: string; file: LibraryFile }[] {
  if (!existsSync(LIBRARY)) return [];
  return readdirSync(LIBRARY)
    .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort()
    .map((name) => ({
      id: name.replace(/\.ya?ml$/, ''),
      file: parse(readFileSync(path.join(LIBRARY, name), 'utf8')) as LibraryFile,
    }));
}

const file = (prompts: LibraryFile['prompts'], more: Partial<LibraryFile> = {}): LibraryFile => ({
  industry: 'SaaS',
  language: 'en',
  prompts,
  ...more,
});

describe('/prompts/library', () => {
  const files = libraryFiles();

  it('starts with five industries, each in a .yml file', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
    expect(readdirSync(LIBRARY).filter((name) => name.endsWith('.yaml'))).toEqual([]);
  });

  it.each(files.map(({ id, file }) => [id, file] as const))(
    '%s.yml passes schema.json',
    (_id, content) => {
      const valid = validate(content);
      expect((validate.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}`)).toEqual(
        [],
      );
      expect(valid).toBe(true);
    },
  );

  it('repeats no prompt in a file, and uses only {brand} and {category}', () => {
    expect(libraryProblems(files)).toEqual([]);
  });

  it('keeps every prompt addable: under the length limit once filled, with a topic that fits', () => {
    // The longest values a person can give: the filled text still fits.
    const values = { brand: 'B'.repeat(100), category: 'c'.repeat(MAX_CATEGORY_LENGTH) };
    for (const { id, file: content } of files) {
      for (const prompt of content.prompts) {
        const filled = fillPlaceholders(prompt.text, values);
        expect(filled, `${id}: ${prompt.text}`).not.toBeNull();
        expect(filled!.length, `${id}: ${prompt.text}`).toBeLessThanOrEqual(MAX_PROMPT_LENGTH);
        if (prompt.topic) expect(prompt.topic.length).toBeLessThanOrEqual(MAX_TOPIC_LENGTH);
      }
    }
  });

  it('covers every funnel stage in every file', () => {
    for (const { id, file: content } of files) {
      for (const stage of LIBRARY_STAGES) {
        expect(
          content.prompts.some((p) => p.stage === stage),
          `${id}.yml has no ${stage} prompt`,
        ).toBe(true);
      }
    }
  });
});

describe('schema.json', () => {
  const prompts = Array.from({ length: 20 }, (_, i) => ({
    text: `What is the best {category} number ${i + 1}?`,
    stage: 'BOFU' as const,
  }));

  it('takes a file with 20 prompts, an optional topic and a category example', () => {
    expect(validate(file(prompts))).toBe(true);
    expect(
      validate(
        file([{ ...prompts[0], topic: 'Pricing' }, ...prompts.slice(1)], {
          category_example: 'payroll software',
        }),
      ),
    ).toBe(true);
  });

  it('refuses too few or too many prompts, a long text, an unknown stage or field', () => {
    expect(validate(file(prompts.slice(0, 19)))).toBe(false);
    expect(validate(file([...prompts, ...prompts, ...prompts.slice(0, 1)]))).toBe(false);
    expect(validate(file([{ text: 'x'.repeat(201), stage: 'TOFU' }, ...prompts.slice(1)]))).toBe(
      false,
    );
    expect(
      validate(file([{ text: prompts[0].text, stage: 'learn' as never }, ...prompts.slice(1)])),
    ).toBe(false);
    expect(validate({ ...file(prompts), owner: 'me' })).toBe(false);
    expect(validate(file(prompts, { language: 'English' }))).toBe(false);
    expect(validate({ industry: 'SaaS', prompts })).toBe(false);
    expect(validate(file([{ text: 'Too short', stage: 'TOFU' }, ...prompts.slice(1)]))).toBe(false);
    expect(
      validate(file([{ ...prompts[0], text: ` ${prompts[0].text}` }, ...prompts.slice(1)])),
    ).toBe(false);
    expect(validate(file([{ ...prompts[0], topic: 't'.repeat(61) }, ...prompts.slice(1)]))).toBe(
      false,
    );
    expect(validate(file(prompts, { industry: 'i'.repeat(61) }))).toBe(false);
    expect(validate(file(prompts, { category_example: '' }))).toBe(false);
  });
});

describe('library.json', () => {
  it('holds every file of /prompts/library (refresh: yarn test -u src/lib/prompt-library)', async () => {
    const library = buildLibrary(libraryFiles());
    await expect(`${JSON.stringify(library, null, 2)}\n`).toMatchFileSnapshot('./library.json');
  });

  it('is what the app loads: the stages as the app names them', async () => {
    const library = await loadPromptLibrary();
    expect(library.sets.map((set) => set.id)).toEqual(
      expect.arrayContaining(['b2b-services', 'ecommerce-fashion', 'fintech', 'saas', 'travel']),
    );
    for (const set of library.sets) {
      expect(set.prompts.length).toBeGreaterThanOrEqual(20);
      expect(set.prompts.every((p) => (FUNNEL_STAGES as readonly string[]).includes(p.stage))).toBe(
        true,
      );
    }
  });
});

describe('buildLibrary', () => {
  it('reads the stage codes as the app stages, by industry name', () => {
    const library = buildLibrary([
      {
        id: 'travel',
        file: file([{ text: 'Where to go?', stage: 'TOFU' }], { industry: 'Travel' }),
      },
      {
        id: 'fintech',
        file: file(
          [
            { text: '{brand} vs banks', stage: 'MOFU', topic: 'Alternatives' },
            { text: 'Best {category}?', stage: 'BOFU' },
          ],
          { industry: 'Fintech', category_example: 'business bank account' },
        ),
      },
    ]);
    expect(library.sets.map((set) => set.id)).toEqual(['fintech', 'travel']);
    expect(library.sets[0]).toEqual({
      id: 'fintech',
      industry: 'Fintech',
      language: 'en',
      categoryExample: 'business bank account',
      prompts: [
        { text: '{brand} vs banks', stage: 'compare', topic: 'Alternatives' },
        { text: 'Best {category}?', stage: 'choose', topic: null },
      ],
    });
    expect(library.sets[1].prompts[0].stage).toBe('learn');
  });
});

describe('libraryProblems', () => {
  it('names a repeated prompt, an unknown placeholder, a stray brace and a repeated industry', () => {
    const problems = libraryProblems([
      {
        id: 'saas',
        file: file([
          { text: 'Best {category} tools?', stage: 'BOFU' },
          { text: 'best  {category} TOOLS?', stage: 'BOFU' },
          { text: 'Is {Brand} any good?', stage: 'MOFU' },
          { text: 'Is {brand any good?', stage: 'MOFU' },
        ]),
      },
      { id: 'SaaS_2', file: file([{ text: 'What is {product}?', stage: 'TOFU' }]) },
    ]);
    expect(problems).toEqual([
      'saas.yml prompt 2: repeats prompt 1',
      'saas.yml prompt 3: unknown placeholder {Brand}',
      'saas.yml prompt 4: a brace without its pair',
      'SaaS_2.yml: name is not kebab-case',
      'SaaS_2.yml: SaaS (en) is already in saas.yml',
      'SaaS_2.yml prompt 1: unknown placeholder {product}',
    ]);
  });
});

describe('placeholders', () => {
  it('lists the placeholders of a text, once each', () => {
    expect(placeholdersIn('Is {brand} the best {category}? {brand}!')).toEqual([
      'brand',
      'category',
    ]);
    expect(placeholdersIn('No placeholder here')).toEqual([]);
    expect(unknownPlaceholders('{brand} {Category} {}')).toEqual(['Category', '']);
  });

  it('fills {brand} and {category} from the brand, every time they appear', () => {
    expect(
      fillPlaceholders('How does {brand} compare to other {category}? Is {brand} worth it?', {
        brand: 'Acme',
        category: 'CRM tools',
      }),
    ).toBe('How does Acme compare to other CRM tools? Is Acme worth it?');
  });

  it('trims a value and keeps it on one line', () => {
    expect(
      fillPlaceholders('Best {category} for teams?', { category: '  project \n management  ' }),
    ).toBe('Best project management for teams?');
  });

  it('gives null while a placeholder the text uses has no value', () => {
    expect(fillPlaceholders('Best {category}?', { brand: 'Acme', category: '  ' })).toBeNull();
    expect(fillPlaceholders('Is {brand} good?', { category: 'CRM' })).toBeNull();
    // A text that doesn't use it doesn't need it.
    expect(fillPlaceholders('Is {brand} good?', { brand: 'Acme', category: '' })).toBe(
      'Is Acme good?',
    );
  });

  it("fills in one pass: a value's own braces stay as typed", () => {
    expect(fillPlaceholders('Best {category}?', { brand: 'Acme', category: '{brand} tools' })).toBe(
      'Best {brand} tools?',
    );
    expect(fillPlaceholders('Top {category}', { category: '$& and $1' })).toBe('Top $& and $1');
  });
});

const SET: LibrarySet = {
  id: 'saas',
  industry: 'SaaS',
  language: 'en',
  categoryExample: 'project management software',
  prompts: [
    { text: 'What is {category}?', stage: 'learn', topic: 'Getting started' },
    { text: 'Alternatives to {brand}?', stage: 'compare', topic: 'Alternatives' },
    { text: 'Is {brand} worth it?', stage: 'choose', topic: null },
  ],
};

describe('fillLibrarySet', () => {
  it('fills every text and marks what the brand already tracks', () => {
    const filled = fillLibrarySet(SET, { brand: 'Acme', category: 'CRM software' }, [
      'alternatives to  ACME?',
    ]);
    expect(filled).toEqual([
      {
        index: 0,
        text: 'What is CRM software?',
        stage: 'learn',
        topic: 'Getting started',
        status: 'ready',
      },
      {
        index: 1,
        text: 'Alternatives to Acme?',
        stage: 'compare',
        topic: 'Alternatives',
        status: 'tracked',
      },
      { index: 2, text: 'Is Acme worth it?', stage: 'choose', topic: null, status: 'ready' },
    ]);
  });

  it('keeps a prompt that needs a category out until one is typed', () => {
    const filled = fillLibrarySet(SET, { brand: 'Acme', category: '' }, []);
    expect(filled.map((p) => p.status)).toEqual(['needs_category', 'ready', 'ready']);
    expect(filled[0].text).toBe('What is {category}?');
  });

  it('marks a filled text past the prompt length limit, and a repeat once filled', () => {
    const long = fillLibrarySet(SET, { brand: 'Acme', category: 'c'.repeat(500) }, []);
    expect(long[0].status).toBe('too_long');
    const repeat = fillLibrarySet(
      {
        ...SET,
        prompts: [
          { text: 'Best {category}?', stage: 'choose', topic: null },
          { text: 'Best {brand}?', stage: 'choose', topic: null },
        ],
      },
      { brand: 'Acme', category: 'acme' },
      [],
    );
    expect(repeat.map((p) => p.status)).toEqual(['ready', 'repeat']);
  });
});

describe('libraryImportRows', () => {
  const filled = fillLibrarySet(SET, { brand: 'Acme', category: 'CRM software' }, [
    'Is Acme worth it?',
  ]);
  const engines = { platforms: ['chatgpt-web'], models: ['gpt-5'], region: 'US' };

  it("sends the filled texts with their stage and the library's topics", () => {
    expect(libraryImportRows(filled, { topic: null, ...engines })).toEqual([
      {
        idx: 0,
        text: 'What is CRM software?',
        topic: 'Getting started',
        platforms: ['chatgpt-web'],
        models: ['gpt-5'],
        regions: ['US'],
        funnelStage: 'learn',
      },
      {
        idx: 1,
        text: 'Alternatives to Acme?',
        topic: 'Alternatives',
        platforms: ['chatgpt-web'],
        models: ['gpt-5'],
        regions: ['US'],
        funnelStage: 'compare',
      },
    ]);
  });

  it("puts every prompt under the brand's topic when one is picked, by its id", () => {
    const rows = libraryImportRows(filled, { topic: { id: 't1', name: 'CRM' }, ...engines });
    expect(rows.map((r) => [r.topic, r.topicId])).toEqual([
      ['CRM', 't1'],
      ['CRM', 't1'],
    ]);
  });

  it('never sends a prompt that is not ready', () => {
    const waiting = fillLibrarySet(SET, { brand: 'Acme', category: '' }, []);
    expect(libraryImportRows(waiting, { topic: null, ...engines }).map((r) => r.text)).toEqual([
      'Alternatives to Acme?',
      'Is Acme worth it?',
    ]);
  });
});
