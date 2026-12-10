import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ prompts: [], cells: [], rpcError: null, rpcArgs: null }));

vi.mock('../config/supabase.js', () => {
  const promptsQuery = () => {
    let from = 0;
    let to = 999;
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      range: (a, b) => {
        from = a;
        to = b;
        return query;
      },
      then: (resolve) => resolve({ data: db.prompts.slice(from, to + 1), error: null }),
    };
    return query;
  };
  return {
    default: {
      from: () => promptsQuery(),
      rpc: (name, args) => {
        db.rpcArgs = { name, args };
        return Promise.resolve(
          db.rpcError ? { data: null, error: db.rpcError } : { data: db.cells, error: null },
        );
      },
    },
  };
});

const { ANSWER_DAYS_WINDOW, FIRM_ANSWER_DAYS, answerDays, loadBrandAnswerDays } =
  await import('./brand-answer-days.js');

const cell = (prompt_id, platform, days) => ({ prompt_id, platform, days });

describe('answerDays', () => {
  it('waits for seven days on every prompt × platform', () => {
    expect(FIRM_ANSWER_DAYS).toBe(7);
    const prompts = [
      { id: 'p1', platforms: ['chatgpt', 'gemini'] },
      { id: 'p2', platforms: ['chatgpt'] },
    ];
    const result = answerDays({
      prompts,
      cells: [cell('p1', 'chatgpt', 9), cell('p1', 'gemini', 7), cell('p2', 'chatgpt', 8)],
    });
    expect(result).toMatchObject({ days: 7, need: 7, firm: true, cells: 3 });
    expect(Object.fromEntries(result.prompts)).toEqual({ p1: 7, p2: 8 });
  });

  it('is the fewest days any cell has, so one slow platform holds it back', () => {
    const result = answerDays({
      prompts: [{ id: 'p1', platforms: ['chatgpt', 'gemini'] }],
      cells: [cell('p1', 'chatgpt', 9), cell('p1', 'gemini', 2)],
    });
    expect(result).toMatchObject({ days: 2, firm: false });
  });

  it("counts a new prompt's cells as empty until its first answers land", () => {
    const result = answerDays({
      prompts: [
        { id: 'p1', platforms: ['chatgpt'] },
        { id: 'p2', platforms: ['chatgpt'] },
      ],
      cells: [cell('p1', 'chatgpt', 12)],
    });
    expect(result).toMatchObject({ days: 0, firm: false, cells: 2 });
    expect(result.prompts.get('p2')).toBe(0);
  });

  it('leaves out a platform the brand has no answers from, which would never fill', () => {
    const result = answerDays({
      prompts: [{ id: 'p1', platforms: ['chatgpt', 'copilot'] }],
      cells: [cell('p1', 'chatgpt', 7)],
    });
    expect(result).toMatchObject({ days: 7, firm: true, cells: 1 });
  });

  it('is 0 and not firm for a brand with no answers yet', () => {
    const result = answerDays({
      prompts: [{ id: 'p1', platforms: ['chatgpt', 'gemini'] }],
      cells: [],
    });
    expect(result).toMatchObject({ days: 0, firm: false, cells: 1 });
  });

  it('is 0 and not firm with no tracked prompt', () => {
    expect(answerDays({ prompts: [], cells: [cell('gone', 'chatgpt', 20)] })).toMatchObject({
      days: 0,
      firm: false,
      cells: 0,
    });
    // A prompt with no platform isn't tracked.
    expect(answerDays({ prompts: [{ id: 'p1', platforms: [] }], cells: [] })).toMatchObject({
      days: 0,
      firm: false,
      cells: 0,
    });
  });

  it('ignores answers of prompts no longer active', () => {
    const result = answerDays({
      prompts: [{ id: 'p1', platforms: ['chatgpt'] }],
      cells: [cell('p1', 'chatgpt', 8), cell('paused', 'chatgpt', 1)],
    });
    expect(result).toMatchObject({ days: 8, firm: true });
  });

  it('takes another wait when asked', () => {
    const input = {
      prompts: [{ id: 'p1', platforms: ['chatgpt'] }],
      cells: [cell('p1', 'chatgpt', 10)],
    };
    expect(answerDays(input, { need: 28 })).toMatchObject({ days: 10, need: 28, firm: false });
  });

  it('never counts past the window', () => {
    const result = answerDays({
      prompts: [{ id: 'p1', platforms: ['chatgpt'] }],
      cells: [cell('p1', 'chatgpt', ANSWER_DAYS_WINDOW + 1)],
    });
    expect(result.days).toBe(ANSWER_DAYS_WINDOW);
  });
});

describe('loadBrandAnswerDays', () => {
  beforeEach(() => {
    db.prompts = [];
    db.cells = [];
    db.rpcError = null;
    db.rpcArgs = null;
  });

  it("reads the brand's active prompts and each cell's days over the window", async () => {
    db.prompts = [{ id: 'p1', platforms: ['chatgpt'] }];
    db.cells = [cell('p1', 'chatgpt', 3)];
    const now = Date.parse('2026-12-10T08:00:00Z');
    const result = await loadBrandAnswerDays('b1', { now });
    expect(result).toMatchObject({ days: 3, firm: false, cells: 1 });
    expect(db.rpcArgs).toEqual({
      name: 'brand_prompt_answer_days',
      args: { p_brand_id: 'b1', p_since: '2026-11-10' },
    });
  });

  it('reads every page of a large brand’s prompts', async () => {
    db.prompts = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, platforms: ['chatgpt'] }));
    db.cells = db.prompts.map((p) => cell(p.id, 'chatgpt', 7));
    const result = await loadBrandAnswerDays('b1');
    expect(result).toMatchObject({ days: 7, firm: true, cells: 1500 });
  });

  it('throws when the count fails, rather than reading as no answers', async () => {
    db.rpcError = { message: 'boom' };
    await expect(loadBrandAnswerDays('b1')).rejects.toThrow('boom');
  });
});
