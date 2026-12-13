import { beforeEach, describe, expect, it, vi } from 'vitest';

// The reads: the facts (conversion_setup_facts, 00617), the organization's
// admins and managers (profiles) and the brand's past lines (notification_sends).
const db = vi.hoisted(() => ({ facts: null, error: null, profiles: [], sends: [], asked: [] }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    rpc: async (name, args) => (
      db.asked.push(['rpc', name, args]),
      { data: db.facts, error: db.error }
    ),
    from: (table) => {
      const filters = [];
      const chain = {
        select: () => chain,
        eq: (column, value) => (filters.push([column, value]), chain),
        in: (column, values) => (filters.push([column, values]), chain),
        then: (resolve) => {
          db.asked.push([table, filters]);
          return resolve({ data: table === 'profiles' ? db.profiles : db.sends, error: null });
        },
      };
      return chain;
    },
  },
}));
const sends = vi.hoisted(() => ({ claimed: true, claims: [], marks: [] }));
vi.mock('./sends.js', () => ({
  claimSend: async (send) => (sends.claims.push(send), sends.claimed),
  markSent: async (send) => void sends.marks.push(send),
}));

const { SETUP_KIND, markSetupSent, needsSetup, readSetupFacts, setupLineDue, setupLineFor } =
  await import('./conversion-setup.js');

const MONDAY = '2026-12-14';
const facts = (extra = {}) => ({
  first_visit_at: '2026-12-01T09:00:00Z',
  visits_7d: 31,
  sources: { conversions: false, google_analytics: false, hubspot: false, shopify: false },
  ready: false,
  ...extra,
});
const brand = (extra = {}) => ({
  organizationId: 'o1',
  brandId: 'b1',
  readers: ['ana', 'bo'],
  monday: MONDAY,
  visitsOf: vi.fn(async () => 31),
  ...extra,
});

beforeEach(() => {
  db.facts = facts();
  db.error = null;
  db.profiles = [{ id: 'ana' }, { id: 'zed' }];
  db.sends = [];
  db.asked = [];
  sends.claimed = true;
  sends.claims = [];
  sends.marks = [];
});

describe('whether a brand needs conversion setup', () => {
  it('is true once AI visits come in and no source is ready', () => {
    expect(needsSetup(facts())).toBe(true);
  });

  it('is false before the first AI visit, once a source is ready, or without facts', () => {
    expect(needsSetup(facts({ first_visit_at: null }))).toBe(false);
    expect(needsSetup(facts({ ready: true }))).toBe(false);
    expect(needsSetup(null)).toBe(false);
  });

  it('reads the facts for the brand, and fails loudly when the read fails', async () => {
    expect(await readSetupFacts('b1')).toEqual(facts());
    expect(db.asked).toEqual([['rpc', 'conversion_setup_facts', { p_brand_id: 'b1' }]]);
    db.error = { message: 'boom' };
    await expect(readSetupFacts('b1')).rejects.toThrow('conversion_setup_facts: boom');
  });
});

describe('at most twice per brand', () => {
  it('goes the first time', () => {
    expect(setupLineDue([], MONDAY)).toBe(true);
  });

  it('goes to everyone in the week it already went', () => {
    expect(setupLineDue([MONDAY], MONDAY)).toBe(true);
    expect(setupLineDue(['2026-11-16', MONDAY], MONDAY)).toBe(true);
  });

  it('goes once more four weeks after the first, not before', () => {
    expect(setupLineDue(['2026-11-23'], MONDAY)).toBe(false);
    expect(setupLineDue(['2026-11-16'], MONDAY)).toBe(true);
  });

  it('never goes a third time', () => {
    expect(setupLineDue(['2026-10-05', '2026-11-02'], MONDAY)).toBe(false);
    expect(setupLineDue(['2026-01-05', '2026-02-02'], '2027-06-07')).toBe(false);
  });
});

describe("a brand's line this week", () => {
  it('goes to its admins and managers among the readers, with the week’s visits', async () => {
    const line = await setupLineFor(brand());
    expect(line).toEqual({ visits: 31, managers: new Set(['ana']) });
    // The organization's admins and managers, and the brand's past lines.
    expect(db.asked.slice(1)).toEqual([
      [
        'profiles',
        [
          ['organization_id', 'o1'],
          ['role', ['admin', 'manager']],
        ],
      ],
      [
        'notification_sends',
        [
          ['kind', SETUP_KIND],
          ['brand_id', 'b1'],
        ],
      ],
    ]);
  });

  it('is nothing once a source is ready, before the first AI visit, and reads no further', async () => {
    db.facts = facts({ ready: true, sources: { hubspot: true } });
    expect(await setupLineFor(brand())).toBeNull();
    db.facts = facts({ first_visit_at: null });
    expect(await setupLineFor(brand())).toBeNull();
    expect(db.asked.map(([what]) => what)).toEqual(['rpc', 'rpc']);
  });

  it('is nothing for readers who aren’t admins or managers', async () => {
    db.profiles = [{ id: 'zed' }];
    const read = brand();
    expect(await setupLineFor(read)).toBeNull();
    expect(read.visitsOf).not.toHaveBeenCalled();
  });

  it('is nothing in a week without AI visits', async () => {
    expect(await setupLineFor(brand({ visitsOf: async () => 0 }))).toBeNull();
    expect(db.asked.map(([what]) => what)).toEqual(['rpc', 'profiles']);
  });

  it('is nothing after its two sends, and once more four weeks after the first', async () => {
    db.sends = [{ subject: '2026-10-05:b1' }, { subject: '2026-11-02:b1' }];
    expect(await setupLineFor(brand())).toBeNull();
    db.sends = [{ subject: '2026-11-23:b1' }];
    expect(await setupLineFor(brand())).toBeNull();
    db.sends = [{ subject: '2026-11-16:b1' }, { subject: '2026-11-16:b1' }];
    expect(await setupLineFor(brand())).toEqual({ visits: 31, managers: new Set(['ana']) });
  });

  it('reads nothing for a brand with no reader', async () => {
    expect(await setupLineFor(brand({ readers: [] }))).toBeNull();
    expect(db.asked).toEqual([]);
  });
});

describe('keeping a sent line', () => {
  it('claims it for the person, the brand and the week, then marks it sent', async () => {
    await markSetupSent({ userId: 'ana', brandId: 'b1', monday: MONDAY });
    const send = { kind: SETUP_KIND, userId: 'ana', brandId: 'b1', subject: `${MONDAY}:b1` };
    expect(sends.claims).toEqual([send]);
    expect(sends.marks).toEqual([send]);
  });

  it('marks nothing it had kept already', async () => {
    sends.claimed = false;
    await markSetupSent({ userId: 'ana', brandId: 'b1', monday: MONDAY });
    expect(sends.marks).toEqual([]);
  });
});
