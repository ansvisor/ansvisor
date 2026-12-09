import { describe, expect, it } from 'vitest';
import type { ContentOpportunity } from '@/types';
import {
  OPPORTUNITY_BOARD_COLUMNS,
  appendOpportunityPage,
  boardFilters,
  boardRereadLimit,
  markReviewedOnBoard,
} from './opportunity-board';

const opp = (id: string) => ({ id }) as ContentOpportunity;

describe('the Opportunities Board', () => {
  it('has a column per status along the lifecycle, without dismissed or archived', () => {
    expect(OPPORTUNITY_BOARD_COLUMNS).toEqual(['new', 'reviewed', 'sent', 'in_progress', 'done']);
  });

  it('reads a column again as far as it showed, in whole pages of 20, at most 200', () => {
    expect(boardRereadLimit(0)).toBe(20);
    expect(boardRereadLimit(20)).toBe(20);
    expect(boardRereadLimit(21)).toBe(40);
    expect(boardRereadLimit(60)).toBe(60);
    expect(boardRereadLimit(1000)).toBe(200);
  });

  it('adds the next cards after the ones read, keeping one read twice once', () => {
    expect(
      appendOpportunityPage([opp('a'), opp('b')], [opp('b'), opp('c')]).map((o) => o.id),
    ).toEqual(['a', 'b', 'c']);
  });

  it("leaves the list's status out of its filters, and the list's own filters as they were", () => {
    const filters = { status: 'done', impact: 'high', sort: 'score' };
    expect(boardFilters(filters)).toEqual({ impact: 'high', sort: 'score' });
    expect(filters.status).toBe('done');
  });

  it('moves a card marked reviewed from New to the top of Reviewed, with both counts', () => {
    const columns = {
      new: { items: [opp('a'), opp('b')], total: 30 },
      reviewed: { items: [opp('r')], total: 1 },
      sent: { items: [], total: 0 },
      in_progress: { items: [], total: 0 },
      done: { items: [], total: 0 },
    };
    const next = markReviewedOnBoard(columns, 'b');
    expect(next.new.items.map((o) => o.id)).toEqual(['a']);
    expect(next.new.total).toBe(29);
    expect(next.reviewed.items.map((o) => o.id)).toEqual(['b', 'r']);
    expect(next.reviewed.items[0].status).toBe('reviewed');
    expect(next.reviewed.total).toBe(2);
    // One not in New (already moved, or never read) changes nothing.
    expect(markReviewedOnBoard(next, 'b')).toBe(next);
  });
});
