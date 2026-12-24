// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Staff's actions on a pitch project (00677): staff only, the account's own
 * pitch (never another workspace's), extend once, end a running one, delete
 * one with its answers in batches first, and one log row each. Supabase is a
 * stand-in that keeps rows per table and applies eq/is/not filters.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const PITCH = '33333333-3333-4333-8333-333333333333';
const BRAND = '44444444-4444-4444-8444-444444444444';

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;

const db = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  tables: {} as Record<string, Record<string, unknown>[]>,
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  batches: [] as number[],
  revalidate: vi.fn(),
}));

vi.mock('next/cache', () => ({ revalidatePath: db.revalidate }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: db.user } }) } }),
}));

function from(table: string) {
  const filters: Filter[] = [];
  let op: { kind: 'update'; payload: Row } | { kind: 'delete' } | null = null;
  const rows = () => (db.tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
  const run = () => {
    const hit = rows();
    if (op?.kind === 'update') for (const row of hit) Object.assign(row, op.payload);
    if (op?.kind === 'delete')
      db.tables[table] = (db.tables[table] ?? []).filter((r) => !hit.includes(r));
    return hit.map((row) => ({ ...row }));
  };
  const builder = {
    select: () => builder,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), builder),
    not: (c: string, _o: string, v: unknown) => (
      filters.push((r) => (r[c] ?? null) !== v),
      builder
    ),
    update: (payload: Row) => ((op = { kind: 'update', payload }), builder),
    delete: () => ((op = { kind: 'delete' }), builder),
    insert: async (payload: Row) => {
      (db.tables[table] ??= []).push(payload);
      return { error: null };
    },
    maybeSingle: async () => ({ data: rows()[0] ? { ...rows()[0] } : null, error: null }),
    then: (resolve: (value: unknown) => unknown) => resolve({ data: run(), error: null }),
  };
  return builder;
}
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.rpc.push({ fn, args });
      return { data: db.batches.shift() ?? 0, error: null };
    },
  },
}));

const { deletePitchProject, endPitchProject, extendPitchProject } =
  await import('./staff-pitch-projects');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };

const pitchRow = (over: Row = {}): Row => ({
  id: PITCH,
  organization_id: ORG,
  brand_id: BRAND,
  brand_name: 'Northwind',
  domain: 'northwind.example',
  started_at: '2026-12-20T12:00:00.000Z',
  expires_at: '2026-12-27T12:00:00.000Z',
  extended_at: null,
  ended_at: null,
  ended_by: null,
  converted_at: null,
  deleted_at: null,
  ending_mailed_at: '2026-12-25T12:00:00.000Z',
  ended_mailed_at: null,
  deleting_mailed_at: null,
  ...over,
});
const brandRow = (over: Row = {}): Row => ({
  id: BRAND,
  organization_id: ORG,
  pitch_expires_at: '2026-12-27T12:00:00.000Z',
  is_active: true,
  staff_stopped_at: null,
  ...over,
});
const pitch = () => db.tables.brand_pitches[0];
const brand = () => db.tables.brands[0];
const logs = () => db.tables.staff_account_changes ?? [];

beforeEach(() => {
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-23T12:00:00Z'));
  db.user = STAFF;
  db.tables = { brand_pitches: [pitchRow()], brands: [brandRow()] };
  db.rpc = [];
  db.batches = [];
  db.revalidate.mockReset();
});

describe('staff pitch actions', () => {
  it('is there for staff only', async () => {
    db.user = { email: 'someone@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(extendPitchProject(ORG, PITCH)).rejects.toThrow('Not found');
    expect(pitch().extended_at).toBeNull();
  });

  it('finds no pitch in another workspace', async () => {
    expect(await endPitchProject(OTHER_ORG, PITCH)).toEqual({ ok: false, reason: 'not_found' });
    expect(await extendPitchProject(ORG, 'not-a-uuid')).toEqual({ ok: false, reason: 'invalid' });
    expect(pitch().ended_at).toBeNull();
  });

  it('extends once by 7 days, sending its reminders again, and logs it', async () => {
    expect(await extendPitchProject(ORG, PITCH)).toEqual({ ok: true });
    expect(pitch().expires_at).toBe('2027-01-03T12:00:00.000Z');
    expect(pitch().extended_at).toBe('2026-12-23T12:00:00.000Z');
    expect(pitch().ending_mailed_at).toBeNull();
    expect(brand().pitch_expires_at).toBe('2027-01-03T12:00:00.000Z');
    expect(logs()).toHaveLength(1);
    expect(logs()[0]).toMatchObject({
      action: 'pitch_extended',
      staff_email: 'staff@ansvisor.example',
    });
    expect(await extendPitchProject(ORG, PITCH)).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it('runs an ended pitch again from today when extended', async () => {
    db.tables.brand_pitches = [
      pitchRow({
        expires_at: '2026-12-21T12:00:00.000Z',
        ended_at: '2026-12-21T12:00:00.000Z',
        ended_by: 'expiry',
      }),
    ];
    db.tables.brands = [
      brandRow({ pitch_expires_at: '2026-12-21T12:00:00.000Z', is_active: false }),
    ];
    expect(await extendPitchProject(ORG, PITCH)).toEqual({ ok: true });
    expect(pitch()).toMatchObject({
      expires_at: '2026-12-30T12:00:00.000Z',
      ended_at: null,
      ended_by: null,
    });
    expect(brand()).toMatchObject({
      pitch_expires_at: '2026-12-30T12:00:00.000Z',
      is_active: true,
    });
  });

  it('ends a running pitch now: paused, its grace from today, no ending e-mail', async () => {
    expect(await endPitchProject(ORG, PITCH)).toEqual({ ok: true });
    expect(pitch()).toMatchObject({
      expires_at: '2026-12-23T12:00:00.000Z',
      ended_at: '2026-12-23T12:00:00.000Z',
      ended_by: 'staff',
    });
    expect(brand()).toMatchObject({
      pitch_expires_at: '2026-12-23T12:00:00.000Z',
      is_active: false,
    });
    expect(logs()[0]).toMatchObject({ action: 'pitch_ended' });
    expect(await endPitchProject(ORG, PITCH)).toEqual({ ok: false, reason: 'not_allowed' });
  });

  it('deletes its answers in batches, then the brand, and keeps the pitch row', async () => {
    db.batches = [2000, 300, 0];
    expect(await deletePitchProject(ORG, PITCH)).toEqual({ ok: true });
    expect(db.rpc).toHaveLength(3);
    expect(db.rpc[0]).toEqual({
      fn: 'delete_brand_results_batch',
      args: { p_brand_id: BRAND, p_limit: 2000 },
    });
    expect(db.tables.brands).toHaveLength(0);
    expect(pitch()).toMatchObject({ deleted_at: '2026-12-23T12:00:00.000Z', ended_by: 'staff' });
    expect(logs()[0]).toMatchObject({ action: 'pitch_deleted' });
  });

  it('never deletes an ordinary brand, nor a converted pitch', async () => {
    db.tables.brands = [brandRow({ pitch_expires_at: null })];
    expect(await deletePitchProject(ORG, PITCH)).toEqual({ ok: false, reason: 'not_found' });
    expect(db.tables.brands).toHaveLength(1);
    db.tables.brand_pitches = [pitchRow({ converted_at: '2026-12-22T00:00:00.000Z' })];
    expect(await deletePitchProject(ORG, PITCH)).toEqual({ ok: false, reason: 'not_allowed' });
    expect(db.rpc).toHaveLength(0);
  });
});
