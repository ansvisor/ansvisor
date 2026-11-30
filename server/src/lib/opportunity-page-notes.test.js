import { describe, expect, it, vi } from 'vitest';

// The generator imports the supabase admin client, whose config exits when
// SUPABASE_* env is absent (as in CI) — stub it before the import chain.
vi.mock('../config/supabase.js', () => ({ default: {} }));

const { buildSchema } = await import('./opportunity-generator.js');
const { assetTypes } = await import('./page-matching.js');

// #2394: the model may say why it set each candidate page aside. The notes
// are optional, and a malformed one never costs the opportunity.

const opportunity = (extra = {}) => ({
  clusterIndex: 0,
  sameAs: null,
  title: 'Write an AI rank tracker comparison',
  description: 'People compare trackers and the brand has no page for it.',
  type: 'owned',
  impact: 'high',
  decision: 'create',
  pageIndexes: [],
  assetType: 'blog_post',
  supportingAssets: [],
  ...extra,
});

describe('buildSchema pageNotes', () => {
  const schema = buildSchema(3, assetTypes('b2b'));

  it('accepts an opportunity without notes', () => {
    const [opp] = schema.parse({ opportunities: [opportunity()] }).opportunities;
    expect(opp.pageNotes).toBeUndefined();
  });

  it('keeps well-formed notes', () => {
    const notes = [{ pageIndex: 1, reason: 'A pricing page.' }];
    const [opp] = schema.parse({
      opportunities: [opportunity({ pageNotes: notes })],
    }).opportunities;
    expect(opp.pageNotes).toEqual(notes);
  });

  it('reads a malformed note as one to drop, and malformed notes as none', () => {
    const [one] = schema.parse({
      opportunities: [opportunity({ pageNotes: [{ pageIndex: 'one', reason: null }] })],
    }).opportunities;
    expect(one.pageNotes).toEqual([{ pageIndex: -1, reason: '' }]);
    const [all] = schema.parse({
      opportunities: [opportunity({ pageNotes: 'none' })],
    }).opportunities;
    expect(all.pageNotes).toBeUndefined();
    expect(all.title).toBe('Write an AI rank tracker comparison');
  });
});
