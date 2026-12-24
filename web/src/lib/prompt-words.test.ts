import { describe, expect, it } from 'vitest';
import { keywordKey, promptWordRanges, usesPromptWords } from './prompt-words';

/** The parts of the prompt the ranges mark. */
const marked = (prompt: string, keywords: string[]) =>
  promptWordRanges(prompt, keywords).map(([start, end]) => prompt.slice(start, end));

describe('usesPromptWords', () => {
  it("is the server's rule: every word in the prompt, in another form too", () => {
    expect(usesPromptWords('top 10 open-source AEO platforms', 'aeo platform')).toBe(true);
    expect(usesPromptWords('top 10 open-source AEO platforms', 'seo software')).toBe(false);
    expect(usesPromptWords('En iyi koşu ayakkabıları hangileri?', 'koşu ayakkabısı')).toBe(true);
  });
});

describe('keywordKey', () => {
  it('reads one keyword alike however Google spelled it', () => {
    expect(keywordKey('Open-Source AEO')).toBe(keywordKey('open source aeo'));
  });
});

describe('promptWordRanges', () => {
  it('marks the words its keywords are made of, in their own forms', () => {
    expect(marked('top 10 open-source AEO platforms', ['aeo platform', 'open source aeo'])).toEqual(
      ['open', 'source', 'AEO', 'platforms'],
    );
  });

  it('marks nothing for a keyword the prompt has no word of, and keeps short words whole', () => {
    expect(marked('best CRM for maintenance teams', ['ai seo'])).toEqual([]);
    expect(marked('AI tools for an AIO audit', ['ai'])).toEqual(['AI']);
  });

  it('finds a word inside a script written without spaces, as written', () => {
    expect(marked('おすすめのプロジェクト管理ツールは？', ['プロジェクト管理ツール'])).toEqual([
      'プロジェクト管理ツール',
    ]);
  });
});
