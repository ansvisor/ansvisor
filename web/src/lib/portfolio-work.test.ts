import { describe, expect, it } from 'vitest';
import {
  isMeasuredOutcome,
  portfolioTabOf,
  sortWork,
  summarizeWork,
  workRow,
  type WorkCounts,
} from './portfolio-work';

const base = {
  id: 'b1',
  name: 'Orkide',
  domain: 'orkide.example',
  logoUrl: null,
  clientGroup: null,
  ownerId: null,
};

const counts: WorkCounts = {
  newTotal: 7,
  suggested: 5,
  inProgress: 3,
  inReview: 1,
  done: 4,
  byAgents: 1,
  measured: 2,
  stuck: 2,
};

describe('portfolioTabOf', () => {
  it('reads Work from the address, Visibility otherwise', () => {
    expect(portfolioTabOf('work')).toBe('work');
    expect(portfolioTabOf('visibility')).toBe('visibility');
    expect(portfolioTabOf('board')).toBe('visibility');
    expect(portfolioTabOf(null)).toBe('visibility');
  });
});

describe('workRow', () => {
  it('counts To do as New less Suggested', () => {
    const row = workRow(base, counts);
    expect(row.toDo).toBe(2);
    expect(row.suggested).toBe(5);
    expect(row.failed).toBe(false);
  });

  it('never shows more agent or measured work than was done', () => {
    const row = workRow(base, { ...counts, done: 1, byAgents: 3, measured: 2 });
    expect(row.byAgents).toBe(1);
    expect(row.measured).toBe(1);
  });

  it('marks a brand it could not read', () => {
    const row = workRow(base, null);
    expect(row.failed).toBe(true);
    expect(row.done).toBeNull();
  });
});

describe('isMeasuredOutcome', () => {
  it('counts a read outcome, not one waiting for a reading', () => {
    expect(isMeasuredOutcome('improved')).toBe(true);
    expect(isMeasuredOutcome('no_change')).toBe(true);
    expect(isMeasuredOutcome('pending_measurement')).toBe(false);
    expect(isMeasuredOutcome(null)).toBe(false);
  });
});

describe('sortWork and summarizeWork', () => {
  const a = workRow({ ...base, id: 'a', name: 'Atlas' }, { ...counts, stuck: 1, suggested: 0 });
  const b = workRow({ ...base, id: 'b', name: 'Birch' }, { ...counts, stuck: 4 });
  const c = workRow({ ...base, id: 'c', name: 'Cedar' }, null);

  it('puts most first, then by name, and an unread brand last', () => {
    expect(sortWork([a, c, b], 'stuck', 'en').map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(sortWork([c, b, a], 'name', 'en').map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('adds up the brands it could read', () => {
    expect(summarizeWork([a, b, c])).toEqual({
      done: 8,
      byAgents: 2,
      suggested: 5,
      suggestedBrands: 1,
      inReview: 2,
      stuck: 5,
    });
  });
});
