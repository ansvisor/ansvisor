import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { audienceFor, ensureAudiences } = await import('./audiences.js');

let rows;
let insertError;
/** The table: filters add up, and a write returns the rows it changed. */
const db = {
  from: () => {
    const filters = [];
    let patch = null;
    const matching = () => rows.filter((r) => filters.every(([c, v]) => (r[c] ?? null) === v));
    const query = {
      select: () => query,
      update: (p) => ((patch = p), query),
      eq: (c, v) => (filters.push([c, v]), query),
      is: (c, v) => (filters.push([c, v]), query),
      then: (done) => {
        const found = matching();
        if (patch) found.forEach((r) => Object.assign(r, patch));
        done({ data: found });
      },
      insert: async (row) => {
        if (insertError) return { error: insertError };
        rows.push({ id: `a${rows.length}`, edited_at: null, ...row });
        return {};
      },
    };
    return query;
  },
};

const brand = { id: 'b1', name: 'Acme' };
const boots = { id: 't1', name: 'Boots' };
const prompts = [
  { text: 'Best boots?', topic: boots },
  { text: 'Best shop?', topic: null },
];
const audience = { needs: [{ id: 'x' }], personas: [{ id: 'p' }], choice: 'buy' };
const write = vi.fn();
const ensure = (over = {}) => ensureAudiences({ brand, prompts, ...over }, { db, write });

beforeEach(() => {
  rows = [];
  insertError = null;
  write.mockReset().mockResolvedValue({ audience, usage: {}, modelId: 'm' });
});

describe('ensureAudiences', () => {
  it("writes the brand's own from every prompt and each topic's from its own, once", async () => {
    expect(await ensure()).toMatchObject({ written: 2 });
    expect(write.mock.calls.map(([i]) => [i.topic?.id ?? null, i.questions])).toEqual([
      [null, ['Best boots?', 'Best shop?']],
      ['t1', ['Best boots?']],
    ]);
    expect(await ensure()).toMatchObject({ written: 0 });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('proposes one again when asked, and that one alone', async () => {
    await ensure();
    write.mockClear();
    expect(await ensure({ again: 't1' })).toMatchObject({ written: 1 });
    expect(write).toHaveBeenCalledTimes(1);
    expect(rows).toHaveLength(2);
  });

  it('never writes over one a person changed, not even while the model writes', async () => {
    await ensure();
    rows[1].edited_at = '2026-12-30';
    write.mockClear();
    await ensure({ again: 't1' });
    expect(write).not.toHaveBeenCalled();

    write.mockImplementation(async () => {
      rows[0].edited_at = '2026-12-30';
      return { audience: { ...audience, choice: 'try' }, usage: {}, modelId: 'm' };
    });
    expect(await ensure({ again: null })).toMatchObject({ written: 0 });
    expect(rows[0].choice).toBe('buy');
  });

  it("leaves another request's proposal that came first", async () => {
    insertError = { code: '23505' };
    expect(await ensure()).toMatchObject({ written: 0 });
  });

  it('keeps what was written when another one fails, and writes only that one next time', async () => {
    write.mockRejectedValueOnce(new Error('provider down'));
    await expect(ensure()).rejects.toThrow('provider down');
    expect(rows.map((r) => r.topic_id)).toEqual(['t1']);
    expect(await ensure()).toMatchObject({ written: 1 });
    expect(rows).toHaveLength(2);
  });

  it('saves nothing for a proposal it cannot use', async () => {
    write.mockResolvedValue({ audience: null, usage: {}, modelId: 'm' });
    expect(await ensure()).toMatchObject({ written: 0, unusable: 2 });
    expect(rows).toEqual([]);
  });
});

describe('audienceFor', () => {
  it("is the topic's, else the brand's own", () => {
    const [own, topic] = [
      { id: 'o', topic_id: null },
      { id: 't', topic_id: 't1' },
    ];
    expect(audienceFor([own, topic], 't1')).toBe(topic);
    expect(audienceFor([own, topic], 't2')).toBe(own);
    expect(audienceFor([own, topic], null)).toBe(own);
    expect(audienceFor([], 't1')).toBeNull();
  });
});
