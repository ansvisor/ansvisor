import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
vi.mock('../logger.js', () => ({ logger: { warn: vi.fn() }, default: { warn: vi.fn() } }));
const { keepReadings } = await import('./readings.js');

const brand = { id: 'b1', brandName: 'Acme' };
const needs = [{ id: 'support', label: 'Support' }];
const answer = (id, response, over = {}) => ({
  result: { id, prompt_id: 'p1', platform: 'chatgpt', created_at: '2026-12-30', response },
  question: 'Which one?',
  needs,
  ...over,
});

let rows;
const db = {
  from: () => ({
    select: () => ({
      eq: (_, brandId) => ({
        in: async (column, values) => ({
          data: rows.filter((r) => r.brand_id === brandId && values.includes(r[column])),
        }),
      }),
    }),
    upsert: async (added) => {
      const ids = added.map((r) => r.result_id);
      rows = [...rows.filter((r) => !ids.includes(r.result_id)), ...added];
      return {};
    },
  }),
};
const read = vi.fn();
const keep = (answers, over = {}) =>
  keepReadings({ brand, competitors: [], answers, ...over }, { db, read });

beforeEach(() => {
  rows = [];
  read.mockReset().mockResolvedValue({ brands: [{ id: 'b1' }], usage: {}, modelId: 'm' });
});

describe('keepReadings', () => {
  it('reads an answer once', async () => {
    expect(await keep([answer('1', 'Acme.')])).toMatchObject({ read: 1, kept: 0 });
    expect(await keep([answer('1', 'Acme.')])).toMatchObject({ read: 0, kept: 1 });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('takes over the reading of an answer that says the same, that day or an earlier one', async () => {
    expect(await keep([answer('1', 'Acme.'), answer('2', 'Acme. ')])).toMatchObject({
      read: 1,
      reused: 1,
    });
    expect(await keep([answer('3', 'Acme.')])).toMatchObject({ read: 0, reused: 1 });
    expect(rows.map((r) => [r.result_id, r.reused])).toEqual([
      ['1', false],
      ['2', true],
      ['3', true],
    ]);
  });

  it("never takes over another brand's reading", async () => {
    await keep([answer('1', 'Acme.')]);
    rows = rows.map((r) => ({ ...r, brand_id: 'other' }));
    expect(await keep([answer('2', 'Acme.')])).toMatchObject({ read: 1, reused: 0 });
  });

  it('reads again when the needs changed', async () => {
    await keep([answer('1', 'Acme.')]);
    const changed = answer('1', 'Acme.', { needs: [{ id: 'price', label: 'Price' }] });
    expect(await keep([changed])).toMatchObject({ read: 1 });
    expect(rows).toHaveLength(1);
  });

  it('stops at the limit and says how many are left', async () => {
    const answers = ['a', 'b', 'c'].map((x) => answer(x, `Acme ${x}.`));
    expect(await keep(answers, { limit: 2 })).toMatchObject({ read: 2, left: 1 });
  });

  it('saves nothing for an answer it could not read, and gives up on a provider that is down', async () => {
    read.mockRejectedValue(new Error('down'));
    const answers = Array.from({ length: 30 }, (_, i) => answer(`${i}`, `Acme ${i}.`));
    const count = await keep(answers);
    expect(rows).toEqual([]);
    expect(count.failed + count.left).toBe(30);
    expect(read.mock.calls.length).toBeLessThan(10);
  });
});
