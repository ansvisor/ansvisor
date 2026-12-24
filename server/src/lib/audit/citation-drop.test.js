import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: { from: vi.fn() } }));

const {
  MIN_AFTER_DAYS,
  MIN_DROP,
  MIN_DROP_SHARE,
  WINDOW_DAYS,
  citationDrop,
  citationWindows,
  describeDrop,
  latestContentChange,
  mainHashOf,
} = await import('./citation-drop.js');

const audit = (id, day, hash, status = 'completed') => ({
  id,
  created_at: `${day}T10:00:00Z`,
  status,
  google_eligibility: hash ? { mainHash: hash } : null,
});

/** Daily counts: `perDay` citations on each day of [from, to]. */
function daily(ranges) {
  const map = new Map();
  for (const [from, to, perDay] of ranges) {
    for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
      map.set(new Date(t).toISOString().slice(0, 10), perDay);
    }
  }
  return map;
}

describe('mainHashOf', () => {
  it('reads the selected column or the stored group', () => {
    expect(mainHashOf({ main_hash: 'a' })).toBe('a');
    expect(mainHashOf({ google_eligibility: { mainHash: 'b' } })).toBe('b');
    expect(mainHashOf({ google_eligibility: null })).toBeNull();
  });
});

describe('latestContentChange', () => {
  it('finds the newest pair of audits in a row whose text differs', () => {
    const change = latestContentChange([
      audit('a3', '2026-12-10', 'y'),
      audit('a2', '2026-12-03', 'x'),
      audit('a1', '2026-11-20', 'x'),
    ]);
    expect(change.later.id).toBe('a3');
    expect(change.earlier.id).toBe('a2');
  });

  it('skips a page whose text stayed the same, or audited once', () => {
    expect(
      latestContentChange([audit('a2', '2026-12-10', 'x'), audit('a1', '2026-12-03', 'x')]),
    ).toBeNull();
    expect(latestContentChange([audit('a1', '2026-12-03', 'x')])).toBeNull();
    expect(latestContentChange([])).toBeNull();
  });

  it('passes over audits without a hash or not completed', () => {
    const change = latestContentChange([
      audit('a4', '2026-12-12', 'y', 'failed'),
      audit('a3', '2026-12-10', 'y'),
      audit('a2', '2026-12-06', null),
      audit('a1', '2026-12-03', 'x'),
    ]);
    expect([change.later.id, change.earlier.id]).toEqual(['a3', 'a1']);
  });
});

describe('citationWindows', () => {
  const change = {
    earlier: audit('a1', '2026-12-03', 'x'),
    later: audit('a2', '2026-12-10', 'y'),
  };

  it('compares the full window before the earlier audit with the one after the later', () => {
    expect(citationWindows(change, new Date('2026-12-30T08:00:00Z'))).toEqual({
      days: WINDOW_DAYS,
      beforeFrom: '2026-11-19',
      beforeTo: '2026-12-02',
      afterFrom: '2026-12-11',
      afterTo: '2026-12-24',
    });
  });

  it('shortens both sides alike while the window after is still filling', () => {
    // Full days after: Dec 11–18, eight of them.
    expect(citationWindows(change, new Date('2026-12-19T08:00:00Z'))).toEqual({
      days: 8,
      beforeFrom: '2026-11-25',
      beforeTo: '2026-12-02',
      afterFrom: '2026-12-11',
      afterTo: '2026-12-18',
    });
  });

  it(`waits for ${MIN_AFTER_DAYS} full days after the change`, () => {
    expect(citationWindows(change, new Date('2026-12-17T08:00:00Z'))).toBeNull();
    expect(citationWindows(change, new Date('2026-12-18T08:00:00Z'))?.days).toBe(MIN_AFTER_DAYS);
  });
});

describe('citationDrop', () => {
  const windows = {
    beforeFrom: '2026-11-19',
    beforeTo: '2026-12-02',
    afterFrom: '2026-12-11',
    afterTo: '2026-12-24',
  };

  it('sums each side and leaves out the days between the audits', () => {
    const counts = daily([
      ['2026-11-19', '2026-12-02', 1],
      ['2026-12-03', '2026-12-10', 50],
      ['2026-12-11', '2026-12-17', 1],
    ]);
    expect(citationDrop(counts, windows)).toEqual({ before: 14, after: 7 });
  });

  it(`needs a drop of at least ${MIN_DROP} citations`, () => {
    const at = new Map([
      ['2026-11-20', MIN_DROP],
      ['2026-12-12', 0],
    ]);
    expect(citationDrop(at, windows)).toEqual({ before: MIN_DROP, after: 0 });
    const under = new Map([['2026-11-20', MIN_DROP - 1]]);
    expect(citationDrop(under, windows)).toBeNull();
  });

  it(`needs a drop of at least ${MIN_DROP_SHARE * 100}% of the citations before`, () => {
    // 100 → 60 is a 40% drop; 100 → 61 is 39%.
    expect(
      citationDrop(
        new Map([
          ['2026-11-20', 100],
          ['2026-12-12', 60],
        ]),
        windows,
      ),
    ).toEqual({ before: 100, after: 60 });
    expect(
      citationDrop(
        new Map([
          ['2026-11-20', 100],
          ['2026-12-12', 61],
        ]),
        windows,
      ),
    ).toBeNull();
  });

  it('is null with no citations, or when they rose', () => {
    expect(citationDrop(new Map(), windows)).toBeNull();
    expect(citationDrop(undefined, windows)).toBeNull();
    expect(
      citationDrop(
        new Map([
          ['2026-11-20', 3],
          ['2026-12-12', 20],
        ]),
        windows,
      ),
    ).toBeNull();
  });
});

describe('describeDrop', () => {
  it('carries the two audits, the days compared and the counts', () => {
    const change = {
      earlier: audit('a1', '2026-12-03', 'x'),
      later: audit('a2', '2026-12-10', 'y'),
    };
    expect(describeDrop(change, { days: 14 }, { before: 18, after: 6 })).toEqual({
      changedAfter: '2026-12-03T10:00:00Z',
      changedBy: '2026-12-10T10:00:00Z',
      previousAuditId: 'a1',
      auditId: 'a2',
      days: 14,
      before: 18,
      after: 6,
    });
    expect(describeDrop(change, { days: 14 }, null)).toBeNull();
  });
});
