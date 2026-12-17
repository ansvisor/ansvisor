import { describe, expect, it } from 'vitest';
import {
  FIRST_DAYS_MS,
  fixFirst,
  inFirstDays,
  summarizeFirstResults,
  type FirstAnswer,
} from './first-results';

const rival = (id: string, position: number | null, mentioned = true) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  position,
  mentioned,
});
const answer = (
  promptId: string,
  brandPosition: number | null,
  rivals: FirstAnswer['rivals'],
): FirstAnswer => ({ promptId, brandPosition, brandMentioned: brandPosition !== null, rivals });

describe('inFirstDays', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  it('holds while every prompt is under three days old', () => {
    expect(inFirstDays([{ createdAt: '2026-12-16T00:00:00Z' }], now)).toBe(true);
    expect(inFirstDays([{ createdAt: new Date(now - FIRST_DAYS_MS - 1).toISOString() }], now)).toBe(
      false,
    );
  });
  it('does not hold with no prompts or an unknown date', () => {
    expect(inFirstDays([], now)).toBe(false);
    expect(inFirstDays([{ createdAt: null }], now)).toBe(false);
  });
});

describe('summarizeFirstResults', () => {
  it('names the competitor ahead on each prompt and the one ahead most often', () => {
    const r = summarizeFirstResults([
      answer('p1', null, [rival('profound', 1), rival('semrush', 3)]),
      answer('p1', null, [rival('profound', 2)]),
      answer('p2', 4, [rival('profound', 1), rival('peec', 6)]),
      answer('p3', 1, [rival('profound', 2)]),
      answer('p4', null, [rival('semrush', null)]),
    ]);
    expect(r.answers).toBe(5);
    expect(r.answersWithBrand).toBe(2);
    expect(r.leaders).toEqual({
      p1: { name: 'Profound', position: 1 },
      p2: { name: 'Profound', position: 1 },
      p4: { name: 'Semrush', position: null },
    });
    expect(r.topRival).toEqual({ name: 'Profound', promptIds: ['p1', 'p2'] });
  });

  it('has no leader where the brand comes first or no competitor is named', () => {
    const r = summarizeFirstResults([
      answer('p1', 1, [rival('profound', 3)]),
      answer('p2', null, [rival('profound', 1, false)]),
    ]);
    expect(r.leaders).toEqual({});
    expect(r.topRival).toBeNull();
  });
});

describe('fixFirst', () => {
  it('picks the led prompt the brand is furthest behind on', () => {
    const r = summarizeFirstResults([
      answer('p1', 3, [rival('profound', 1)]),
      answer('p2', null, [rival('profound', 1)]),
    ]);
    expect(fixFirst(r, { p1: 3, p2: null })).toBe('p2');
  });
  it('is null when nothing is led', () => {
    expect(fixFirst(summarizeFirstResults([]), {})).toBeNull();
  });
});
