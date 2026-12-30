import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FRESH_FIGURES_RULE,
  currentYear,
  promptYearRule,
  refreshYears,
  todayLine,
  withoutYear,
  yearRule,
} from './current-year.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

// A year written into generated text goes stale on New Year's Day: the
// generators are told this year, and past years read as this year.

describe('refreshYears', () => {
  it('shows a past year as this year, and moves a range to end this year', () => {
    expect(refreshYears('Best coffee subscriptions of 2025', 2027)).toBe(
      'Best coffee subscriptions of 2027',
    );
    expect(refreshYears('Top 10 CRM tools in 2026?', 2027)).toBe('Top 10 CRM tools in 2027?');
    expect(refreshYears('The 2025-2026 season guide', 2027)).toBe('The 2026-2027 season guide');
    expect(refreshYears('Ranking 2025 – 2026', 2027)).toBe('Ranking 2026 – 2027');
  });

  it('leaves this year, later years, history and older years alone', () => {
    expect(refreshYears('Expand the 2026 ranking', 2026)).toBe('Expand the 2026 ranking');
    expect(refreshYears('Plans for 2027 and 2026-2027', 2026)).toBe('Plans for 2027 and 2026-2027');
    expect(refreshYears('What changed since 2025', 2027)).toBe('What changed since 2025');
    expect(refreshYears('Coffee trends from 2025 to now', 2027)).toBe(
      'Coffee trends from 2025 to now',
    );
    expect(refreshYears('Espresso history in 2019', 2027)).toBe('Espresso history in 2019');
    expect(refreshYears('Model 20256 review', 2027)).toBe('Model 20256 review');
  });

  it('passes empty text through', () => {
    expect(refreshYears(null, 2027)).toBeNull();
    expect(refreshYears('', 2027)).toBe('');
  });
});

/** Every place that has a model write prompts to track. */
const PROMPT_WRITERS = [
  './keyword-import-job.js',
  './page-prompt-suggestions.js',
  './prompt-data-sets.js',
  './prompt-suggestion-refresh.js',
  './business-hub/topic-prompts.js',
  '../routes/prompts.js',
];

// A prompt is asked every day for months: no "in 2026" in it.
describe('withoutYear', () => {
  it.each([
    ['Best project management tools in 2026?', 'Best project management tools?'],
    ['What are the best cars of 2026 in Germany?', 'What are the best cars in Germany?'],
    ['Best CRM tools for small teams 2026', 'Best CRM tools for small teams'],
    ["Ev fiyatları 2026'da ne civarda?", 'Ev fiyatları ne civarda?'],
    ['Kira fiyatları 2026 yılında ne kadar oldu?', 'Kira fiyatları ne kadar oldu?'],
    ['2026 yılı için ideal aile arabaları hangileri?', 'İdeal aile arabaları hangileri?'],
    ['Sahilde 2026 yaz tatili için ev önerileri.', 'Sahilde yaz tatili için ev önerileri.'],
    ['Beste CRM-Software im Jahr 2026?', 'Beste CRM-Software?'],
    ['Meilleurs logiciels CRM en 2026 ?', 'Meilleurs logiciels CRM?'],
    ['Migliori auto del 2026?', 'Migliori auto?'],
    ['Mejores coches de 2026', 'Mejores coches'],
    ['Melhores carros em 2026?', 'Melhores carros?'],
    ['Beste laptops van 2026?', 'Beste laptops?'],
    ['Najlepsze laptopy w 2026 roku?', 'Najlepsze laptopy?'],
    ['2026年におすすめのCRMは？', 'おすすめのCRMは？'],
    ['2026年最好的笔记本电脑有哪些？', '最好的笔记本电脑有哪些？'],
    ['2026년에 가장 좋은 노트북은?', '가장 좋은 노트북은?'],
    ['أفضل السيارات في عام 2026؟', 'أفضل السيارات؟'],
  ])('takes the year out of %s', (text, expected) => {
    expect(withoutYear(text)).toBe(expected);
  });

  it('keeps a model year, also beside a year that goes', () => {
    for (const text of [
      'Best 2026 model SUV',
      '2026 model SUV fiyatları nedir?',
      'Beste Modelle 2026',
      '2026年モデルのSUVは？',
    ]) {
      expect(withoutYear(text)).toBe(text);
    }
    expect(withoutYear('2026 yılında alınacak 2026 model SUV hangisi?')).toBe(
      'Alınacak 2026 model SUV hangisi?',
    );
  });

  it('keeps what is not the year of asking', () => {
    for (const text of [
      'What changed since 2025?',
      'Which phones were released in 2026?',
      'Plans for the 2026-2027 season',
      'Espresso history in 2019',
      'A flat for 2026 euros a month',
      'Best CRM tools',
      'In 2026?',
      '',
    ]) {
      expect(withoutYear(text)).toBe(text);
    }
    expect(withoutYear(null)).toBeNull();
  });
});

describe('the generators', () => {
  it('get the current year and a rule to leave years out unless one belongs', () => {
    expect(currentYear(new Date('2027-01-01T00:00:00Z'))).toBe(2027);
    const rule = yearRule(2027);
    expect(rule).toContain('Current year: 2027');
    expect(rule).toContain('Leave years out');
    expect(rule).not.toContain('2026');
  });

  it('tell a prompt writer to name no year but a model year', () => {
    const rule = promptYearRule(2027);
    expect(rule).toContain('never write a year');
    expect(rule).toContain('"in 2027"');
    expect(rule).toContain('a 2027 model SUV');
  });

  it('reach every generator that writes prompts or opportunity titles', () => {
    expect(source('./opportunity-generator.js')).toContain('${yearRule()}');
    for (const path of PROMPT_WRITERS) {
      const code = source(path);
      expect(code, path).toContain('${promptYearRule()}');
      // Told so, and cleaned as well: the model often writes one all the same.
      expect(code, path).toContain('withoutYear(');
      // No example or instruction writes the year in by itself.
      expect(code, path).not.toMatch(/\$\{\s*(?:currentYear|new Date\(\)\.getFullYear\(\))\s*\}/);
    }
    // Onboarding's prompts and its topics' prompts; the suggestions' refresh
    // lives in prompt-suggestion-refresh.js.
    expect(source('../routes/prompts.js').match(/promptYearRule\(\)/g)).toHaveLength(2);
  });
});

// A draft written on 29 December 2026 opened with 2025's market size.
describe("a page's dated figures", () => {
  it('are this year’s and next year’s at the end of a year, last year’s only early in one', () => {
    expect(FRESH_FIGURES_RULE).toContain("From October to December: this year's, and next year's");
    expect(FRESH_FIGURES_RULE).toContain("never last year's");
    expect(FRESH_FIGURES_RULE).toContain('From January to September');
    expect(FRESH_FIGURES_RULE).toContain('A forecast is said as a forecast');
  });

  it('are asked for wherever facts are written or looked up, with the day', () => {
    // Its own line in RESEARCH_RULE (the writer, the fixes, a rewrite) and in the search's rules.
    expect(source('./content-research.js').match(/\$\{FRESH_FIGURES_RULE\}/g)).toHaveLength(2);
    for (const path of ['./content-writer.js', './content-agent.js', './content-research.js']) {
      expect(source(path), path).toMatch(/return `\$\{todayLine\(/);
    }
    expect(todayLine(new Date('2026-12-29T22:00:00Z'))).toBe('Today is 2026-12-29.');
  });
});
