import { describe, expect, it, vi } from 'vitest';

// gsc-suggestions (its tokens) imports the admin client, whose config exits
// without SUPABASE_* env, as in CI.
vi.mock('../config/supabase.js', () => ({ default: {} }));

import {
  SHORT_TOPIC_RULE,
  coversText,
  foldText,
  formatAvoidNames,
  sameTopicName,
  topicWords,
} from './topic-names.js';

/** Topic names compared by their words (the owner's topic plan, 2026-12-11). */

describe('topicWords', () => {
  it('reads a name and a page address alike, accents and case aside', () => {
    expect(topicWords('Çocuk Pantolon')).toEqual(['cocuk', 'pantolon']);
    expect(topicWords('cocuk-pantolon')).toEqual(['cocuk', 'pantolon']);
    expect(foldText('KIŞLIK İç Giyim')).toBe('kislik ic giyim');
  });
});

describe('sameTopicName', () => {
  it('is the same topic with the same words, endings aside', () => {
    expect(sameTopicName('Çocuk pantolonları', 'çocuk pantolon')).toBe(true);
    expect(sameTopicName('Running shoes', 'running shoe')).toBe(true);
  });

  it('is another topic when one holds more words, or other words', () => {
    expect(sameTopicName('AI Marketing', 'Marketing')).toBe(false);
    expect(sameTopicName('Çocuk giyim', 'Çocuk pantolon')).toBe(false);
    expect(sameTopicName('', 'Tents')).toBe(false);
  });
});

describe('coversText', () => {
  const covers = (name, text) => coversText(topicWords(name), topicWords(text));

  it("covers a search holding all the topic's words, or one inside the topic", () => {
    expect(covers('Çocuk pantolon', 'kız çocuk pantolon modelleri')).toBe(true);
    expect(covers('Çocuk pantolon', 'pantolon')).toBe(true);
  });

  it('does not cover a search about something else', () => {
    expect(covers('Çocuk giyim', 'çocuk pantolon')).toBe(false);
    expect(covers('Tents', '')).toBe(false);
  });
});

describe('the rules a model is given', () => {
  it('asks for short categories, never questions', () => {
    expect(SHORT_TOPIC_RULE).toContain('a short category or area of 1-3 words');
    expect(SHORT_TOPIC_RULE).toContain('Never a question or a sentence');
  });

  it("lists the brand's names once, and nothing without them", () => {
    const text = formatAvoidNames(['Kids clothing', ' Kids clothing ', 'AEO']);
    expect(text.match(/• Kids clothing/g)).toHaveLength(1);
    expect(text).toContain('• AEO');
    expect(text).toContain('nor a synonym or near-duplicate of one');
    expect(formatAvoidNames([])).toBe('');
  });
});
