import { describe, expect, it } from 'vitest';
import { dayInRange, noteInput, parseBrandNotes, withNote } from './brand-notes';

const BRAND = '33333333-3333-3333-3333-333333333333';
const note = (id: string, day: string) => ({ id, day, title: id, body: '' });

describe('a brand’s notes (#4234)', () => {
  it('takes a real day and a title, the details optional', () => {
    const ok = noteInput.parse({ brandId: BRAND, day: '2026-12-16', title: '  New site ' });
    expect(ok).toMatchObject({ day: '2026-12-16', title: 'New site', body: '' });
    expect(noteInput.safeParse({ brandId: BRAND, day: '2026-02-30', title: 'x' }).success).toBe(
      false,
    );
    expect(noteInput.safeParse({ brandId: BRAND, day: '2026-12-16', title: ' ' }).success).toBe(
      false,
    );
  });

  it('leaves out a row it can’t read', () => {
    expect(parseBrandNotes([note('n1', '2026-12-16'), { id: 'n2' }, null])).toEqual([
      note('n1', '2026-12-16'),
    ]);
    expect(parseBrandNotes(null)).toEqual([]);
  });

  it('knows the days of a range, an open end included', () => {
    const range = { from: '2026-12-01', to: '2026-12-30' };
    expect(dayInRange('2026-12-01', range)).toBe(true);
    expect(dayInRange('2026-11-30', range)).toBe(false);
    expect(dayInRange('2026-12-31', range)).toBe(false);
    expect(dayInRange('2020-01-01', { from: null, to: null })).toBe(true);
  });

  it('puts a saved note in place of its old self', () => {
    const list = [note('n2', '2026-12-20'), note('n1', '2026-12-16')];
    const saved = withNote(list, { ...note('n1', '2026-12-22'), title: 'Moved' });
    expect(saved.map((n) => [n.id, n.day])).toEqual([
      ['n1', '2026-12-22'],
      ['n2', '2026-12-20'],
    ]);
  });
});
