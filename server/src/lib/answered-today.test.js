import { describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rows: [],
  pending: [],
  error: null,
  pendingError: null,
  calls: [],
}));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const call = { table };
      db.calls.push(call);
      const pending = table === 'cloro_pending_tasks';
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
        range: async () =>
          pending
            ? { data: db.pendingError ? null : db.pending, error: db.pendingError }
            : { data: db.error ? null : db.rows, error: db.error },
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
      new Map([
        [answerKey({ promptId: 'p1', platform: 'chatgpt-web', region: 'TR' }), 1],
        [answerKey({ promptId: 'p2', platform: 'gemini-web' }), 1],
        [answerKey({ promptId: 'p1', platform: 'claude', region: 'US', model: 'claude-y' }), 1],
      ]),
    );
    expect(db.calls[0].since).toBe('2026-12-04T00:00:00.000Z');
  });

  it('keys the tasks asked today that still wait for their answer as answered', async () => {
    db.rows = [{ prompt_id: 'p1', platform: 'chatgpt-web', region: null, model_used: 'gpt-x' }];
    db.pending = [
      { prompt_id: 'p2', scraper_id: 'chatgpt-web', region: null },
      { prompt_id: 'p2', scraper_id: 'google-ai-overview', region: 'TR' },
    ];
    db.calls = [];
    const keys = await answeredTodayKeys('b1', ['p1', 'p2'], {
      apiPlatforms,
      now: new Date('2026-12-11T10:09:00Z'),
    });
    expect(keys).toEqual(
      new Map([
        [answerKey({ promptId: 'p1', platform: 'chatgpt-web' }), 1],
        [answerKey({ promptId: 'p2', platform: 'chatgpt-web' }), 1],
        [answerKey({ promptId: 'p2', platform: 'google-ai-overview', region: 'TR' }), 1],
      ]),
    );
    const pendingRead = db.calls.find((call) => call.table === 'cloro_pending_tasks');
    expect(pendingRead).toMatchObject({ ids: ['p1', 'p2'], since: '2026-12-11T00:00:00.000Z' });
    db.pending = [];
  });

  it('counts each answer and pending task, for prompts on more than one run a day', async () => {
    db.rows = [
      { prompt_id: 'p1', platform: 'chatgpt-web', region: 'TR', model_used: null },
      { prompt_id: 'p1', platform: 'chatgpt-web', region: 'TR', model_used: null },
    ];
    db.pending = [{ prompt_id: 'p1', scraper_id: 'chatgpt-web', region: 'TR' }];
    const keys = await answeredTodayKeys('b1', ['p1'], { apiPlatforms });
    expect(keys.get(answerKey({ promptId: 'p1', platform: 'chatgpt-web', region: 'TR' }))).toBe(3);
    db.pending = [];
  });

  it('throws when the pending tasks can’t be read', async () => {
    db.rows = [];
    db.pendingError = { message: 'timeout' };
    await expect(answeredTodayKeys('b1', ['p1'], { apiPlatforms })).rejects.toThrow(
      'answers pending today: timeout',
    );
    db.pendingError = null;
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
