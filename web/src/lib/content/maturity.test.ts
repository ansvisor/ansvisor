import { describe, expect, it } from 'vitest';
import {
  PREVIEW_EXAMPLE_KEYS,
  moveReason,
  planMaturity,
  previewExampleKey,
  type MaturityMove,
  type OpportunityMaturity,
} from './maturity';

const move = (over: Partial<MaturityMove> = {}): MaturityMove => ({
  id: 'o1',
  title: 'A need',
  from: 2,
  to: 3,
  prompts: 4,
  seen: 2,
  competitor: null,
  ...over,
});

describe('previewExampleKey', () => {
  it.each([
    ['ecommerce', 'ecommerce'],
    ['b2b', 'b2b'],
    ['b2c', 'b2c'],
    ['app', 'app'],
  ])('explains demand for a %s site with its own example', (siteType, key) => {
    expect(previewExampleKey(siteType)).toBe(key);
  });

  it.each([[null], [undefined], [''], ['something else']])(
    'is neutral when no site type is set (%s)',
    (siteType) => {
      expect(previewExampleKey(siteType)).toBe('none');
    },
  );

  it('has an example for every site type and the neutral one', () => {
    expect(PREVIEW_EXAMPLE_KEYS).toEqual(['ecommerce', 'b2b', 'b2c', 'app', 'none']);
  });
});

describe('moveReason', () => {
  it('moves a need down because the brand already shows up there', () => {
    expect(moveReason(move())).toEqual({ key: 'reasonSeen', values: { seen: 2, prompts: 4 } });
  });

  it('moves a need up because the brand shows up for few of its prompts', () => {
    expect(moveReason(move({ from: 3, to: 1, seen: 1 }))).toEqual({
      key: 'reasonFew',
      values: { seen: 1, prompts: 4 },
    });
  });

  it('moves a need up because the brand shows up for none, naming who does', () => {
    expect(moveReason(move({ from: 3, to: 1, seen: 0 }))).toEqual({
      key: 'reasonUnseen',
      values: { prompts: 4 },
    });
    expect(moveReason(move({ from: 3, to: 1, seen: 0, competitor: 'rival.test' }))).toEqual({
      key: 'reasonUnseenRival',
      values: { prompts: 4, competitor: 'rival.test' },
    });
  });

  it('says other needs scored higher when nothing about this one explains it', () => {
    expect(moveReason(move({ seen: 0 })).key).toBe('reasonOthers');
    expect(moveReason(move({ prompts: 0, seen: 0 })).key).toBe('reasonOthers');
  });
});

describe('planMaturity', () => {
  const preview: OpportunityMaturity = { state: 'preview', days: 2, need: 7 };
  const firm: OpportunityMaturity = {
    state: 'firm',
    need: 7,
    firmedAt: '2026-12-09T00:00:00.000Z',
    moves: [],
  };

  it('says the preview when some Plan row comes from a preview', () => {
    expect(planMaturity(preview, [{}, { preview: true }])).toBe(preview);
    expect(planMaturity(preview, [{}, { firmed: true }])).toBeNull();
  });

  it('says it firmed up when some Plan row comes from one firmed up', () => {
    expect(planMaturity(firm, [{ firmed: true }])).toBe(firm);
    expect(planMaturity(firm, [{}])).toBeNull();
  });

  it('says nothing without a notice', () => {
    expect(planMaturity(null, [{ preview: true }])).toBeNull();
    expect(planMaturity(undefined, [])).toBeNull();
  });
});
