import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('./brand-delete.js', () => ({ deleteBrand: vi.fn() }));
vi.mock('./email.js', () => ({ sendEmail: vi.fn() }));
vi.mock('./lifecycle-emails/reads.js', () => ({ orgAdmins: vi.fn(async () => ['admin-1']) }));
vi.mock('./pulse/audience.js', () => ({
  emailsOf: vi.fn(async ([id]) => [`${id}@agency.example`]),
}));
vi.mock('./i18n.js', async (original) => ({
  ...(await original()),
  uiLanguagesOf: vi.fn(async (ids) => new Map(ids.map((id) => [id, 'en']))),
}));

const { GRACE_DAYS, mailPitch, renderPitchEmail, sweepPitchProjects } =
  await import('./pitch-sweep.js');

/**
 * Pitch projects (00677): each hour the ended ones stop, their three e-mails
 * go once each, and the unconverted ones are deleted GRACE_DAYS after their
 * end. A converted pitch is never touched. The tables are a stand-in.
 */

const ORG = 'org-1';
const NOW = new Date('2026-12-23T10:00:00Z');
const at = (days) => new Date(NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

function fakeDb(tables) {
  const writes = [];
  const test = (row, [op, column, value]) => {
    const cell = row[column] ?? null;
    if (op === 'eq') return cell === value;
    if (op === 'is') return cell === value;
    if (op === 'not') return cell !== null;
    if (op === 'lte') return cell !== null && cell <= value;
    if (op === 'gt') return cell !== null && cell > value;
    throw new Error(op);
  };
  const db = {
    writes,
    from: (table) => {
      const filters = [];
      let values = null;
      let limit = Infinity;
      const rows = () => (tables[table] ?? []).filter((row) => filters.every((f) => test(row, f)));
      const chain = {
        select: () => chain,
        update: (next) => ((values = next), chain),
        eq: (c, v) => (filters.push(['eq', c, v]), chain),
        is: (c, v) => (filters.push(['is', c, v]), chain),
        not: (c) => (filters.push(['not', c]), chain),
        lte: (c, v) => (filters.push(['lte', c, v]), chain),
        gt: (c, v) => (filters.push(['gt', c, v]), chain),
        order: () => chain,
        limit: (n) => ((limit = n), chain),
        maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
        then: (resolve) => {
          const found = rows().slice(0, limit);
          if (values) {
            writes.push({ table, values, filters: [...filters] });
            for (const row of found) Object.assign(row, values);
          }
          return resolve({ data: found.map((row) => ({ ...row })), error: null });
        },
      };
      return chain;
    },
  };
  return db;
}

const pitchRow = (overrides = {}) => ({
  id: 'p1',
  organization_id: ORG,
  brand_id: 'b1',
  brand_name: 'Northwind Bikes',
  created_by: 'maker-1',
  expires_at: at(1),
  ended_at: null,
  ended_by: null,
  converted_at: null,
  deleted_at: null,
  ending_mailed_at: null,
  ended_mailed_at: null,
  deleting_mailed_at: null,
  ...overrides,
});

const brandRow = (overrides = {}) => ({
  id: 'b1',
  organization_id: ORG,
  is_active: true,
  pitch_expires_at: at(1),
  ...overrides,
});

let mail;
let remove;

beforeEach(() => {
  mail = vi.fn(async () => 'sent');
  remove = vi.fn(async () => {});
});

describe('sweepPitchProjects', () => {
  it('stops a pitch whose end has passed, once', async () => {
    const tables = {
      brand_pitches: [pitchRow({ expires_at: at(-0.1) })],
      brands: [brandRow({ pitch_expires_at: at(-0.1) })],
    };
    const db = fakeDb(tables);

    const done = await sweepPitchProjects({ db, now: NOW, remove, mail });

    expect(done.ended).toBe(1);
    expect(tables.brands[0].is_active).toBe(false);
    expect(tables.brand_pitches[0]).toMatchObject({
      ended_at: NOW.toISOString(),
      ended_by: 'expiry',
    });
    // Keyed by the brand AND its organization, and only while it is still a pitch.
    expect(db.writes[0].filters).toEqual(
      expect.arrayContaining([
        ['eq', 'id', 'b1'],
        ['eq', 'organization_id', ORG],
        ['not', 'pitch_expires_at'],
      ]),
    );
    expect(mail).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'p1' }),
      'ended',
      expect.anything(),
    );

    const again = await sweepPitchProjects({ db, now: NOW, remove, mail });
    expect(again.ended).toBe(0);
  });

  it('sends the e-mail 2 days before the end, and none earlier', async () => {
    const tables = {
      brand_pitches: [pitchRow({ expires_at: at(1.5) }), pitchRow({ id: 'p2', expires_at: at(3) })],
      brands: [brandRow()],
    };
    await sweepPitchProjects({ db: fakeDb(tables), now: NOW, remove, mail });
    expect(mail.mock.calls.map(([pitch, kind]) => [pitch.id, kind])).toEqual([['p1', 'ending']]);
  });

  it('warns 2 days before the deletion, and deletes after the grace days', async () => {
    const tables = {
      brand_pitches: [
        pitchRow({
          id: 'warn',
          brand_id: 'b1',
          expires_at: at(-12.5),
          ended_at: at(-12.5),
          ended_by: 'expiry',
          ended_mailed_at: at(-12),
        }),
        pitchRow({
          id: 'gone',
          brand_id: 'b2',
          expires_at: at(-GRACE_DAYS - 0.1),
          ended_at: at(-14),
          ended_by: 'expiry',
          ended_mailed_at: at(-14),
          deleting_mailed_at: at(-2),
        }),
      ],
      brands: [
        brandRow({ pitch_expires_at: at(-12.5) }),
        brandRow({ id: 'b2', pitch_expires_at: at(-14.1) }),
      ],
    };

    const done = await sweepPitchProjects({ db: fakeDb(tables), now: NOW, remove, mail });

    expect(mail.mock.calls.map(([pitch, kind]) => [pitch.id, kind])).toEqual([
      ['warn', 'deleting'],
    ]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('b2');
    expect(done.deleted).toBe(1);
    expect(tables.brand_pitches[1].deleted_at).toBe(NOW.toISOString());
  });

  it('never touches a converted pitch, even if its row says otherwise', async () => {
    const tables = {
      brand_pitches: [
        pitchRow({
          id: 'converted',
          expires_at: at(-20),
          ended_at: at(-20),
          converted_at: at(-19),
        }),
        // Converted but the row's mark was lost: the brand is no longer a pitch.
        pitchRow({
          id: 'cleared',
          brand_id: 'b3',
          expires_at: at(-20),
          ended_at: at(-20),
          ended_by: 'expiry',
        }),
      ],
      brands: [brandRow({ id: 'b3', pitch_expires_at: null })],
    };
    const done = await sweepPitchProjects({ db: fakeDb(tables), now: NOW, remove, mail });
    expect(remove).not.toHaveBeenCalled();
    expect(mail).not.toHaveBeenCalled();
    expect(done).toEqual({ ended: 0, mailed: 0, deleted: 0 });
  });
});

describe('mailPitch', () => {
  beforeEach(() => {
    vi.stubEnv('RESEND_API_KEY', 'test');
    vi.stubEnv('RESEND_FROM_EMAIL', 'hello@ansvisor.example');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sends once to the admins and whoever started it, and gives the claim back when nothing went out', async () => {
    const tables = {
      brand_pitches: [pitchRow()],
      profiles: [{ id: 'maker-1', organization_id: ORG }],
    };
    const db = fakeDb(tables);
    const send = vi.fn(async () => true);

    expect(await mailPitch(tables.brand_pitches[0], 'ending', { db, now: NOW, send })).toBe('sent');
    expect(send.mock.calls.map(([message]) => message.to[0]).sort()).toEqual([
      'admin-1@agency.example',
      'maker-1@agency.example',
    ]);
    expect(tables.brand_pitches[0].ending_mailed_at).toBe(NOW.toISOString());
    // Taken: the next run sends nothing.
    expect(await mailPitch(tables.brand_pitches[0], 'ending', { db, now: NOW, send })).toBe(
      'skipped',
    );
    expect(send).toHaveBeenCalledTimes(2);

    const refused = vi.fn(async () => false);
    expect(await mailPitch(tables.brand_pitches[0], 'ended', { db, now: NOW, send: refused })).toBe(
      'skipped',
    );
    expect(tables.brand_pitches[0].ended_mailed_at).toBeNull();
  });

  it('leaves out a starter who left the workspace', async () => {
    const tables = {
      brand_pitches: [pitchRow()],
      profiles: [{ id: 'maker-1', organization_id: 'other' }],
    };
    const send = vi.fn(async () => true);
    await mailPitch(tables.brand_pitches[0], 'ending', { db: fakeDb(tables), now: NOW, send });
    expect(send.mock.calls.map(([message]) => message.to[0])).toEqual(['admin-1@agency.example']);
  });
});

describe('renderPitchEmail', () => {
  it('names the brand and the day that matters, in the reader’s language', () => {
    const pitch = { brand: 'Northwind <Bikes>', expiresAt: '2026-12-28T10:00:00Z' };
    const ending = renderPitchEmail('ending', pitch, 'en');
    expect(ending.subject).toBe('Your pitch project for Northwind <Bikes> ends on December 28');
    expect(ending.html).toContain('Northwind &lt;Bikes&gt;');
    expect(ending.html).not.toContain('Northwind <Bikes>');
    // The deletion day: 14 days after the end.
    expect(renderPitchEmail('deleting', pitch, 'en').subject).toContain('January 11');
    expect(renderPitchEmail('ended', pitch, 'tr').subject).toBe(
      'Northwind <Bikes> pitch projeniz bitti',
    );
  });
});
