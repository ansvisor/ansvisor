import { describe, expect, it } from 'vitest';
import {
  EMPTY_PROMPT_VIEW,
  promptViewFilters,
  promptViewState,
  withoutGone,
  type PromptViewState,
} from './prompt-saved-views';
import { readViewConfig, sameFilters } from './saved-views';

const RIVAL = '33333333-3333-3333-3333-333333333333';
const state: PromptViewState = {
  platform: 'chatgpt-web',
  region: 'TR',
  status: 'paused',
  performance: 'late',
  source: null,
  stage: 'none',
  rival: RIVAL,
  tags: ['spring', 'campaign'],
  tagMatch: 'any',
  work: 'todo',
  frequency: 'weekly',
  search: '  coffee ',
  sort: { key: 'topic', dir: 'asc' },
};

describe('a saved view', () => {
  it('holds only the choices made, and gives them back', () => {
    expect(promptViewFilters(EMPTY_PROMPT_VIEW)).toEqual({});
    expect(promptViewState({})).toEqual(EMPTY_PROMPT_VIEW);
    const filters = promptViewFilters(state);
    expect(filters).not.toHaveProperty('source');
    expect(promptViewState(filters)).toEqual({ ...state, search: 'coffee' });
  });

  it('leaves out a choice it does not know', () => {
    expect(
      promptViewState({ platform: 'nope', stage: 'x', sort: 'y', status: 'z', tags: 'one' }),
    ).toEqual(EMPTY_PROMPT_VIEW);
  });

  it('is the same whatever the order of its filters and tags', () => {
    expect(
      sameFilters({ stage: 'none', tags: ['a', 'b'] }, { tags: ['b', 'a'], stage: 'none' }),
    ).toBe(true);
    expect(sameFilters({ stage: 'none' }, {})).toBe(false);
  });

  it('reads a stored config leniently', () => {
    expect(readViewConfig(null)).toEqual({ filters: {} });
    expect(
      readViewConfig({ filters: { a: 'x', b: 3, c: ['y'], d: [] }, columns: { order: ['topic'] } }),
    ).toEqual({ filters: { a: 'x', c: ['y'] } });
    expect(
      readViewConfig({ filters: {}, columns: { order: ['topic'], hidden: [] } }).columns,
    ).toEqual({ order: ['topic'], hidden: [] });
  });
});

describe('withoutGone', () => {
  it('opens without a tag, location and competitor the brand no longer has, and says which', () => {
    const { state: open, gone } = withoutGone(state, {
      tags: ['campaign'],
      regions: ['US'],
      rival: false,
    });
    expect(open).toMatchObject({ tags: ['campaign'], region: '', rival: null, stage: 'none' });
    expect(gone).toEqual({ tags: ['spring'], region: 'TR', rival: true });
    // One tag left: matching any or all is the same, so the view isn't "changed".
    expect(promptViewFilters(open)).not.toHaveProperty('tagMatch');
  });

  it('keeps everything while the lists are not read yet', () => {
    expect(withoutGone(state, { tags: null, regions: null, rival: true })).toEqual({
      state,
      gone: null,
    });
  });
});
