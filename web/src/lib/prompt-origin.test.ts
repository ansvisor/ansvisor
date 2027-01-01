import { describe, expect, it } from 'vitest';
import {
  countOrigins,
  importOrigin,
  originPrompts,
  pageOrigin,
  pagePromptOrigin,
  promptOriginsFrom,
  suggestionOrigin,
  validPromptOrigin,
  type PromptOrigins,
} from './prompt-origin';

/** Where a tracked prompt was added from (prompts.added_from, 00751). */

describe('validPromptOrigin', () => {
  it('keeps a known source, its text trimmed and cut', () => {
    expect(validPromptOrigin({ source: 'gsc', detail: '  best   shoes ', other: 1 })).toEqual({
      source: 'gsc',
      detail: 'best shoes',
    });
    expect(validPromptOrigin({ source: 'gsc', detail: 'x'.repeat(5000) })?.detail).toHaveLength(
      200,
    );
    expect(validPromptOrigin({ source: 'fanout', count: -1, kind: 'x' })).toEqual({
      source: 'fanout',
    });
  });

  it('refuses anything else, and "unknown": that is only ever read', () => {
    for (const value of [null, 'gsc', {}, { source: 'nope' }, { source: 'unknown' }]) {
      expect(validPromptOrigin(value)).toBeNull();
    }
  });
});

describe('the paths that add prompts', () => {
  it("keeps By topic's topic, and nothing for a path it doesn't know", () => {
    expect(importOrigin('topic', 'Hiking')).toEqual({ source: 'topic', detail: 'Hiking' });
    expect(importOrigin('import', 'Hiking')).toEqual({ source: 'import' });
    expect(importOrigin('gsc', 'Hiking')).toBeNull();
  });

  it("keeps a page's path without its query", () => {
    expect(pageOrigin('https://acme.com/shoes?token=1#top')).toEqual({
      source: 'url',
      detail: '/shoes',
    });
    expect(pageOrigin(null)).toEqual({ source: 'url' });
  });
});

describe('suggestionOrigin', () => {
  it('names the agents for an own-words suggestion, and nothing for an unknown source', () => {
    expect(suggestionOrigin({ source: 'llm', source_data: null })).toEqual({ source: 'agents' });
    expect(suggestionOrigin({ source: 'heuristic', source_data: null })).toEqual({
      source: 'agents',
    });
    // The person's own list, from the Playbook's prompt fill.
    expect(suggestionOrigin({ source: 'llm', source_data: { own: true } })).toEqual({
      source: 'import',
    });
    expect(suggestionOrigin({ source: 'later', source_data: {} })).toBeNull();
    expect(suggestionOrigin({ source: null, source_data: null })).toBeNull();
  });

  it('keeps the source when its data is missing or broken', () => {
    for (const source of [
      'gsc',
      'ga',
      'chatgpt',
      'fanout',
      'catalog',
      'gap',
      'data_set',
    ] as const) {
      expect(suggestionOrigin({ source, source_data: { bad: true } })).toEqual({ source });
    }
  });
});

describe('promptOriginsFrom', () => {
  it('takes what was written, else the suggestion, else unknown: never a guess', () => {
    expect(
      promptOriginsFrom({
        id: ['a', 'b', 'c', 'd'],
        added_from: [{ source: 'manual' }, null, null, { source: 'from_a_later_version' }],
        suggestion_source: [null, 'llm', null, null],
        suggestion_data: [null, null, null, null],
      }),
    ).toEqual({
      a: { source: 'manual' },
      b: { source: 'agents' },
      c: { source: 'unknown' },
      d: { source: 'unknown' },
    });
  });
});

describe('the filter', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const origins: PromptOrigins = {
    a: { source: 'manual' },
    b: { source: 'gsc' },
    c: { source: 'gsc' },
  };

  it('keeps one source, or every row with none picked', () => {
    expect(originPrompts(rows, 'gsc', origins).map((p) => p.id)).toEqual(['b', 'c']);
    expect(originPrompts(rows, null, null)).toBe(rows);
    expect(originPrompts(rows, 'gsc', null)).toEqual([]);
  });

  it('counts the rows left, and lists every source the brand has', () => {
    expect(countOrigins([{ id: 'b' }], rows, origins)).toEqual({ manual: 0, gsc: 1 });
  });
});

it('takes a page’s prompt by the search it is from, and by the page for anything else', () => {
  const page = 'https://acme.example/boots?ref=1';
  expect(pagePromptOrigin({ source: 'gsc', detail: 'snow boots' }, page)).toEqual({
    source: 'gsc',
    detail: 'snow boots',
  });
  for (const said of [
    null,
    { source: 'gsc' },
    { source: 'url' },
    { source: 'manual', detail: 'x' },
  ])
    expect(pagePromptOrigin(said, page)).toEqual({ source: 'url', detail: '/boots' });
});
