import { beforeEach, describe, expect, it, vi } from 'vitest';

// The read goes through the admin client's rpc: stub it, as the config
// hard-exits without SUPABASE_* env.
const rpc = vi.hoisted(() => ({ calls: [], result: { data: null, error: null }, throws: null }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    rpc: async (...args) => {
      rpc.calls.push(args);
      if (rpc.throws) throw rpc.throws;
      return rpc.result;
    },
  },
}));

const { LOST_LISTED, lostUrlOf, readLostWeek, summarizeLost } = await import('./lost.js');

/**
 * Lost this week in the weekly e-mails and the weekly Slack Pulse: the same
 * function as Visibility › Lost this week (00591), summed up for a message.
 */

const cell = (id, extra = {}) => ({
  prompt_id: `p${id}`,
  text: `prompt ${id}`,
  platform: 'chatgpt-web',
  kind: 'gone',
  before: { answers: 7, mentions: 5, position: 2.4 },
  now: { answers: 7, mentions: 0, position: null },
  rival: null,
  ...extra,
});

const RAW = {
  complete: true,
  as_of: '2026-12-06',
  cells: [
    cell(1, {
      rival: { competitor_id: 'c1', name: 'Northbound', mentions: 4, before_mentions: 1 },
    }),
    cell(1, {
      platform: 'gemini-web',
      kind: 'dropped',
      before: { answers: 7, mentions: 6, position: 1.2 },
      now: { answers: 7, mentions: 4, position: 3.4 },
      rival: { competitor_id: 'c2', name: 'Kettle', mentions: 3, before_mentions: 0 },
    }),
    cell(2, {
      rival: { competitor_id: 'c1', name: 'Northbound', mentions: 2, before_mentions: 0 },
    }),
    cell(3),
    { prompt_id: 'p9', kind: 'gone' },
  ],
  last_week_lost: 3,
  regained: 1,
};

describe('summarizeLost', () => {
  it('counts the spots and prompts, names who took the most, and lists the first few', () => {
    expect(summarizeLost(RAW)).toEqual({
      asOf: '2026-12-06',
      losses: 4,
      prompts: 3,
      lastWeekLost: 3,
      regained: 1,
      rival: { name: 'Northbound', count: 2 },
      top: [
        {
          text: 'prompt 1',
          platform: 'chatgpt-web',
          kind: 'gone',
          before: 2,
          now: null,
          rival: 'Northbound',
        },
        {
          text: 'prompt 1',
          platform: 'gemini-web',
          kind: 'dropped',
          before: 1,
          now: 3,
          rival: 'Kettle',
        },
        {
          text: 'prompt 2',
          platform: 'chatgpt-web',
          kind: 'gone',
          before: 2,
          now: null,
          rival: 'Northbound',
        },
      ],
    });
    expect(LOST_LISTED).toBe(3);
  });

  it('is nothing when nothing was lost or the answer isn’t one', () => {
    expect(summarizeLost({ ...RAW, cells: [] })).toBeNull();
    expect(summarizeLost(null)).toBeNull();
    expect(summarizeLost('oops')).toBeNull();
    expect(summarizeLost({ as_of: '2026-12-06' })).toBeNull();
  });

  it('gives a tie to the competitor listed first, and none when no one took a place', () => {
    const tie = summarizeLost({
      ...RAW,
      cells: [cell(1, { rival: { name: 'Kettle' } }), cell(2, { rival: { name: 'Northbound' } })],
    });
    expect(tie.rival).toEqual({ name: 'Kettle', count: 1 });
    expect(summarizeLost({ cells: [cell(1)] }).rival).toBeNull();
  });
});

describe('readLostWeek', () => {
  beforeEach(() => {
    rpc.calls = [];
    rpc.result = { data: RAW, error: null };
    rpc.throws = null;
  });

  it('reads the brand’s latest week, or the week ending on the day given', async () => {
    expect((await readLostWeek('b1'))?.losses).toBe(4);
    await readLostWeek('b1', { to: '2026-12-06' });
    expect(rpc.calls).toEqual([
      ['visibility_lost_prompts', { p_brand_id: 'b1' }],
      ['visibility_lost_prompts', { p_brand_id: 'b1', p_to: '2026-12-06' }],
    ]);
  });

  it('is nothing, never an error, before 00591 or when the read fails', async () => {
    rpc.result = { data: null, error: { code: 'PGRST202', message: 'not found' } };
    expect(await readLostWeek('b1')).toBeNull();
    rpc.result = { data: null, error: { code: '57014', message: 'timeout' } };
    expect(await readLostWeek('b1')).toBeNull();
    rpc.throws = new Error('network');
    expect(await readLostWeek('b1')).toBeNull();
  });
});

describe('lostUrlOf', () => {
  it('is Visibility’s address with /lost', () => {
    expect(lostUrlOf('https://app.test/dashboard/insights')).toBe(
      'https://app.test/dashboard/insights/lost',
    );
    expect(lostUrlOf('https://app.test/dashboard/insights/')).toBe(
      'https://app.test/dashboard/insights/lost',
    );
  });
});
