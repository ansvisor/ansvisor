import { describe, expect, it } from 'vitest';
import type { CompetitorComparisonData, CompetitorComparisonEntry } from '@/lib/actions/tracking';
import { orderPlatforms, rivalTable } from './rivals-table';

const brand = (over: Partial<CompetitorComparisonEntry>): CompetitorComparisonEntry => ({
  name: 'X',
  avgVisibilityScore: 0,
  visibilityRate: 0,
  visiblePrompts: 0,
  promptCount: 10,
  change: null,
  score: null,
  scoreChange: null,
  mentionAnswers: 0,
  citationAnswers: 0,
  positionFactor: null,
  totalMentions: 0,
  totalCitations: 0,
  resultCount: 0,
  isOwnBrand: false,
  ...over,
});

const data: CompetitorComparisonData = {
  brands: [
    brand({
      name: 'Hoka',
      isOwnBrand: true,
      visibilityRate: 64,
      totalMentions: 20,
      positionFactor: 0.5,
    }),
    brand({
      name: 'Nike',
      competitorId: 'n',
      visibilityRate: 68,
      totalMentions: 60,
      positionFactor: 0.4,
    }),
    brand({ name: 'Asics', competitorId: 'a', visibilityRate: 40, totalMentions: 20 }),
  ],
  providerRows: [
    { provider: 'Perplexity', Hoka: 50, Nike: 70, Asics: 30 },
    { provider: 'Claude', Hoka: 55, Nike: 60, Asics: 35 },
    { provider: 'Google AI Overviews', Hoka: 70, Nike: 65, Asics: 45 },
    { provider: 'ChatGPT', Hoka: 60, Nike: 72, Asics: 41 },
    { provider: 'Gemini', Hoka: 66, Nike: 61, Asics: 38 },
  ],
};

describe('orderPlatforms', () => {
  it('puts ChatGPT, Gemini and Google AI Overviews first, then the rest by name', () => {
    expect(
      orderPlatforms(['Perplexity', 'Claude', 'Google AI Overviews', 'ChatGPT', 'Gemini', 'Grok']),
    ).toEqual(['ChatGPT', 'Gemini', 'Google AI Overviews', 'Claude', 'Grok', 'Perplexity']);
    expect(orderPlatforms(['Grok', 'Gemini'])).toEqual(['Gemini', 'Grok']);
  });
});

describe('rivalTable', () => {
  it('ranks every brand on visibility, overall and per platform', () => {
    const table = rivalTable(data, 'visibility');
    expect(table.platforms).toEqual([
      'ChatGPT',
      'Gemini',
      'Google AI Overviews',
      'Claude',
      'Perplexity',
    ]);
    expect(table.rows.map((r) => [r.name, r.all, r.cells])).toEqual([
      ['Nike', 68, [72, 61, 65, 60, 70]],
      ['Hoka', 64, [60, 66, 70, 55, 50]],
      ['Asics', 40, [41, 38, 45, 35, 30]],
    ]);
  });

  it('gives share of voice overall only, your row first on a tie', () => {
    const table = rivalTable(data, 'shareOfVoice');
    expect(table.platforms).toEqual([]);
    expect(table.rows.map((r) => [r.name, r.all])).toEqual([
      ['Nike', 60],
      ['Hoka', 20],
      ['Asics', 20],
    ]);
  });

  it('puts a brand never named last on position', () => {
    expect(rivalTable(data, 'position').rows.map((r) => [r.name, r.all])).toEqual([
      ['Hoka', 0.5],
      ['Nike', 0.4],
      ['Asics', null],
    ]);
  });

  it('gives sentiment for your brand only', () => {
    expect(rivalTable(data, 'sentiment', 34).rows.map((r) => [r.name, r.all])).toEqual([
      ['Hoka', 34],
      ['Nike', null],
      ['Asics', null],
    ]);
  });
});
