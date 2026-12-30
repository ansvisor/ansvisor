import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  result: { data: null as unknown, error: null as unknown },
  update: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        update: (row: unknown) => (db.update(row), chain),
        maybeSingle: async () => db.result,
        then: (done: (r: unknown) => unknown) => Promise.resolve(db.result).then(done),
      };
      return chain;
    },
  }),
}));
const { assertWritable } = vi.hoisted(() => ({ assertWritable: vi.fn(async () => {}) }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable }));

import { getPromptRules, setPromptRules } from './prompt-rules';

const BRAND = '5f0c7f0e-2f0b-4a55-9c3e-0d8a3f1f7a11';

beforeEach(() => {
  vi.clearAllMocks();
  assertWritable.mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the prompt suggestion rules', () => {
  it('reads a brand’s, and null before 00764 or without the brand', async () => {
    db.result = { data: { prompt_rules: ['No rentals'] }, error: null };
    expect(await getPromptRules(BRAND)).toEqual(['No rentals']);
    db.result = {
      data: null,
      error: { code: '42703', message: 'column brands.prompt_rules does not exist' },
    };
    expect(await getPromptRules(BRAND)).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
    db.result = { data: null, error: null };
    expect(await getPromptRules(BRAND)).toBeNull();
    expect(await getPromptRules('nope')).toBeNull();
  });

  it('saves valid ones, and says so when no row changed, as for an analyst', async () => {
    db.result = { data: [{ prompt_rules: ['No rentals'] }], error: null };
    expect(await setPromptRules(BRAND, ['No rentals'])).toEqual({
      ok: true,
      rules: ['No rentals'],
    });
    expect(db.update).toHaveBeenCalledWith({ prompt_rules: ['No rentals'] });
    db.result = { data: [], error: null };
    expect(await setPromptRules(BRAND, ['No rentals'])).toEqual({ ok: false, reason: 'failed' });
  });

  it('writes nothing for rules past the limits or on a read-only workspace', async () => {
    expect(await setPromptRules(BRAND, ['x'.repeat(301)])).toEqual({
      ok: false,
      reason: 'invalid',
    });
    assertWritable.mockRejectedValueOnce(new Error('read-only'));
    expect(await setPromptRules(BRAND, ['Short'])).toEqual({ ok: false, reason: 'failed' });
    expect(db.update).not.toHaveBeenCalled();
  });
});
