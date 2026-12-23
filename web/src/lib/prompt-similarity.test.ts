import { describe, expect, it } from 'vitest';
import {
  NEAR_DUPLICATE_THRESHOLD,
  createPromptSimilarityIndex,
  normalizePromptText,
  promptSimilarity,
} from '@/lib/prompt-similarity';

describe('prompt-similarity', () => {
  it('normalises case, punctuation, possessives, and extra whitespace', () => {
    expect(normalizePromptText("  Best women's   running-shoes?! ")).toBe(
      'best women running shoes',
    );
    expect(normalizePromptText('En iyi proje yönetim araçları hangileri?')).toBe(
      'en iyi proje yönetim araçları hangileri',
    );
  });

  it('matches punctuation, word order, possessive, and simple plural variants', () => {
    expect(
      promptSimilarity('best running shoes for women', "Best women's running shoes?"),
    ).toBeGreaterThanOrEqual(NEAR_DUPLICATE_THRESHOLD);
    expect(
      promptSimilarity(
        'best project management tools for agencies',
        'Best agency project management tool!',
      ),
    ).toBeGreaterThanOrEqual(NEAR_DUPLICATE_THRESHOLD);
    expect(
      promptSimilarity(
        'best CRM software for small businesses',
        'small business best CRM software',
      ),
    ).toBeGreaterThanOrEqual(NEAR_DUPLICATE_THRESHOLD);
  });

  it('supports non-Latin scripts without mangling tokens', () => {
    expect(promptSimilarity('Лучшие кроссовки для бега', 'лучшие кроссовки для бега!')).toBe(1);
    expect(promptSimilarity('أفضل أحذية الجري للنساء', 'أفضل أحذية الجري للنساء؟')).toBe(1);
    expect(
      promptSimilarity('おすすめのランニングシューズは？', 'おすすめのランニングシューズ'),
    ).toBeGreaterThanOrEqual(NEAR_DUPLICATE_THRESHOLD);
    expect(promptSimilarity('おすすめのランニングシューズ', '会計ソフトの比較')).toBeLessThan(
      NEAR_DUPLICATE_THRESHOLD,
    );
  });

  it('does not match clearly different prompts or distinct audiences', () => {
    expect(
      promptSimilarity('best running shoes for men', 'best running shoes for women'),
    ).toBeLessThan(NEAR_DUPLICATE_THRESHOLD);
    expect(
      promptSimilarity('best CRM for startups', 'best accounting software for agencies'),
    ).toBeLessThan(NEAR_DUPLICATE_THRESHOLD);
    expect(promptSimilarity('', 'best running shoes')).toBe(0);
    expect(promptSimilarity('???', '!!!')).toBe(0);
  });

  it('skips exact promptKey matches and finds newly added batch entries', () => {
    const index = createPromptSimilarityIndex(['Best running shoes for women']);
    expect(index.findMatch('  best running shoes for women  ')).toBeNull();
    expect(index.findMatch("Best women's running shoes?")).toMatchObject({
      text: 'Best running shoes for women',
    });

    expect(index.findMatch('top yoga mat brands')).toBeNull();
    index.add('Top yoga mat brand');
    expect(index.findMatch('top yoga mat brands?')).toMatchObject({
      text: 'Top yoga mat brand',
    });
  });

  it('stays fast across thousands of existing prompts', () => {
    const existing = Array.from(
      { length: 3_000 },
      (_, i) => `best enterprise software category${i} tool for teams`,
    );
    const start = performance.now();
    const index = createPromptSimilarityIndex(existing);
    const hit = index.findMatch('Best enterprise software category2450 tools?');
    const miss = index.findMatch('totally unrelated espresso grinder comparison');
    const elapsedMs = performance.now() - start;

    expect(hit?.text).toBe('best enterprise software category2450 tool for teams');
    expect(miss).toBeNull();
    expect(elapsedMs).toBeLessThan(500);
  });
});
