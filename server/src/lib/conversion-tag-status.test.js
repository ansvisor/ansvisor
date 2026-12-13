import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 00615: whether a brand's conversions tag works, for the Settings card.
 * The time seen is written at most once per brand every ten minutes; a
 * test's conversion each time; a test is read from the event's own mark.
 */

const writes = [];
let writeError = null;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => ({
      update: (fields) => ({
        eq: async (col, val) => {
          writes.push({ table, fields, [col]: val });
          return { error: writeError };
        },
      }),
    }),
  },
}));
vi.mock('./logger.js', () => {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return { default: logger, logger };
});

const {
  MAX_REMEMBERED_BRANDS,
  TAG_SEEN_EVERY_MS,
  clearConversionTagNotes,
  noteConversionTag,
  testEvent,
} = await import('./conversion-tag-status.js');
const { default: logger } = await import('./logger.js');

const NOW = Date.parse('2026-12-13T10:42:00Z');
const at = (ms) => new Date(ms).toISOString();

beforeEach(() => {
  writes.length = 0;
  writeError = null;
  clearConversionTagNotes();
  vi.mocked(logger.warn).mockClear();
});

describe('testEvent', () => {
  const body = {
    k: 'cv',
    id: 'ansvisor-test-abc12345',
    u: 'https://acme.example/thanks?email=ann@example.com',
    f: { s: 'test', u: 'https://acme.example/pricing', at: NOW - 60_000 },
    g: 'signup',
    o: 'form',
    test: 1,
  };

  it('reads a test’s conversion and page: the goal, and the path without its query string', () => {
    expect(testEvent(body)).toEqual({ kind: 'conversion', goal: 'signup', path: '/thanks' });
    expect(testEvent({ ...body, k: 'pv', g: undefined, o: undefined })).toEqual({
      kind: 'page',
      goal: null,
      path: '/thanks',
    });
    // An email in the path stays out, as in a journey's events.
    expect(testEvent({ ...body, u: 'https://acme.example/welcome/ann%40example.com' })?.path).toBe(
      '/welcome/[email]',
    );
    expect(testEvent({ ...body, u: 'https://acme.example' })?.path).toBe('/');
  });

  it('is nothing for an event that isn’t a test, or that it can’t read', () => {
    expect(testEvent({ ...body, test: undefined })).toBeNull();
    expect(testEvent({ ...body, g: undefined })).toBeNull();
    expect(testEvent({ ...body, g: 'refund' })).toBeNull();
    expect(testEvent({ ...body, u: 'ftp://acme.example/' })).toBeNull();
    expect(testEvent({ ...body, id: 'short' })).toBeNull();
    expect(testEvent(null)).toBeNull();
  });
});

describe('noteConversionTag', () => {
  it('writes the time seen at most once per brand every ten minutes', async () => {
    await noteConversionTag('b1', null, { now: NOW });
    await noteConversionTag('b1', null, { now: NOW + 60_000 });
    await noteConversionTag('b2', null, { now: NOW + 60_000 });
    await noteConversionTag('b1', null, { now: NOW + TAG_SEEN_EVERY_MS });
    expect(writes).toEqual([
      { table: 'brands', fields: { conversion_tag_seen_at: at(NOW) }, id: 'b1' },
      { table: 'brands', fields: { conversion_tag_seen_at: at(NOW + 60_000) }, id: 'b2' },
      {
        table: 'brands',
        fields: { conversion_tag_seen_at: at(NOW + TAG_SEEN_EVERY_MS) },
        id: 'b1',
      },
    ]);
  });

  it('writes a test’s conversion each time, with the time seen; a test’s page only as seen', async () => {
    const page = { kind: 'page', goal: null, path: '/pricing' };
    const conversion = { kind: 'conversion', goal: 'demo', path: '/thanks' };
    await noteConversionTag('b1', page, { now: NOW });
    await noteConversionTag('b1', page, { now: NOW + 1_000 });
    await noteConversionTag('b1', conversion, { now: NOW + 2_000 });
    await noteConversionTag('b1', conversion, { now: NOW + 3_000 });
    expect(writes.map((w) => w.fields)).toEqual([
      { conversion_tag_seen_at: at(NOW) },
      ...[2_000, 3_000].map((ms) => ({
        conversion_tag_seen_at: at(NOW + ms),
        conversion_test_at: at(NOW + ms),
        conversion_test_goal: 'demo',
        conversion_test_path: '/thanks',
      })),
    ]);
    // The test's write counts as the time seen: none again for ten minutes.
    await noteConversionTag('b1', null, { now: NOW + 4_000 });
    expect(writes).toHaveLength(3);
  });

  it('logs a write that fails, never throws, and tries again only ten minutes later', async () => {
    writeError = { code: '42703', message: 'column "conversion_tag_seen_at" does not exist' };
    await expect(noteConversionTag('b1', null, { now: NOW })).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    await noteConversionTag('b1', null, { now: NOW + 1_000 });
    expect(writes).toHaveLength(1);
  });

  it('remembers a bounded number of brands, forgetting the one written longest ago', async () => {
    for (let i = 0; i < MAX_REMEMBERED_BRANDS; i += 1) {
      await noteConversionTag(`b${i}`, null, { now: NOW });
    }
    await noteConversionTag('another', null, { now: NOW });
    writes.length = 0;
    // b0 was forgotten for "another": written again (b1 goes for it); b2 is still remembered.
    await noteConversionTag('b0', null, { now: NOW + 1_000 });
    await noteConversionTag('b2', null, { now: NOW + 1_000 });
    expect(writes.map((w) => w.id)).toEqual(['b0']);
  });
});
