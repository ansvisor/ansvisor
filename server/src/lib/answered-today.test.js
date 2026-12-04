import { describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rows: [], error: null, calls: [] }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const call = {};
      db.calls.push(call);
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: (_c, ids) => {
          call.ids = ids;
          return chain;
        },
        gte: (_c, since) => {
          call.since = since;
          return chain;
        },
        order: () => chain,
        range: async () => ({ data: db.error ? null : db.rows, error: db.error }),
      };
      return chain;
    },
  },
}));

const { answerKey, answeredTodayKeys, utcDayStart } = await import('./answered-today.js');
const apiPlatforms = new Set(['chatgpt', 'gemini', 'claude']);

describe('answeredTodayKeys', () => {
  it("keys today's answers by prompt, engine and location, and API models by model too", async () => {
    db.rows = [
      { prompt_id: 'p1', platform: 'chatgpt-web', region: 'TR', model_used: 'gpt-x' },
      { prompt_id: 'p2', platform: 'gemini-web', region: null, model_used: null },
      { prompt_id: 'p1', platform: 'claude', region: 'US', model_used: 'claude-y' },
    ];
    db.calls = [];
    const keys = await answeredTodayKeys('b1', ['p1', 'p2'], {
      apiPlatforms,
      now: new Date('2026-12-04T15:30:00Z'),
    });
    expect(keys).toEqual(
      new Set([
        answerKey({ promptId: 'p1', platform: 'chatgpt-web', region: 'TR' }),
        answerKey({ promptId: 'p2', platform: 'gemini-web' }),
        answerKey({ promptId: 'p1', platform: 'claude', region: 'US', model: 'claude-y' }),
      ]),
    );
    expect(db.calls[0].since).toBe('2026-12-04T00:00:00.000Z');
  });

  it('throws when the answers can’t be read', async () => {
    db.error = { message: 'timeout' };
    await expect(answeredTodayKeys('b1', ['p1'], { apiPlatforms })).rejects.toThrow('timeout');
    db.error = null;
  });
});

describe('utcDayStart', () => {
  it('is midnight UTC of the day', () => {
    expect(utcDayStart(new Date('2026-12-04T23:59:00Z'))).toBe('2026-12-04T00:00:00.000Z');
  });
});
