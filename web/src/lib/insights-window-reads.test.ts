import { describe, expect, it, vi } from 'vitest';
import { insightsWindowClient } from './insights-window-reads';
import type { ComparisonWindows } from './insights-windows';

const WINDOWS: ComparisonWindows = {
  cur: { kind: 'days', days: { dayFrom: '2026-12-20', dayTo: '2026-12-26' } },
  prev: { kind: 'days', days: { dayFrom: '2026-12-13', dayTo: '2026-12-19' } },
  windowDays: 7,
};
const CUR = { p_day_from: '2026-12-20', p_day_to: '2026-12-26' };
const PREV = { p_day_from: '2026-12-13', p_day_to: '2026-12-19' };
const BOTH = {
  p_cur_from: '2026-12-20',
  p_cur_to: '2026-12-26',
  p_prev_from: '2026-12-13',
  p_prev_to: '2026-12-19',
};
const PASSES: Record<string, unknown> = {
  insights_window_prompts_daily: {
    visible: { cur: 'visible now', prev: 'visible before' },
    tracked: { cur: 5, prev: 0 },
    platforms: 'every prompt',
    platforms_same: 'same prompts',
    drivers: 'drivers',
  },
  // By p_current: this window's half, then the other's.
  insights_window_competitors_side_daily: (current: boolean) =>
    current
      ? {
          competitors: 'rivals now',
          funnel: 'funnel now',
          leads: 'leads',
          topics: 'topics',
          same_prompts: { complete: true, rank_complete: false, both: 7, only: 2, side: 'now' },
        }
      : {
          competitors: 'rivals before',
          funnel: 'funnel before',
          same_prompts: { complete: true, rank_complete: true, both: 7, only: 3, side: 'before' },
        },
  insights_window_competitors_daily: {
    competitors: { cur: 'rivals now', prev: 'rivals before' },
    leads: 'leads',
    topics: 'topics',
    funnel: { cur: 'funnel now', prev: 'funnel before' },
    same_prompts: 'same',
  },
};

function setup(
  opts: Partial<Parameters<typeof insightsWindowClient>[2]> = {},
  answer: (name: string, args?: Record<string, unknown>) => { data: unknown; error: unknown } = (
    name,
    args,
  ) => {
    const pass = PASSES[name];
    return {
      data: typeof pass === 'function' ? pass(args?.p_current === true) : (pass ?? `own ${name}`),
      error: null,
    };
  },
) {
  const rpc = vi.fn<
    (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
  >(async (name, args) => answer(name, args));
  const from = vi.fn(function (this: unknown) {
    return this;
  });
  const client = { rpc, from };
  const wrapped = insightsWindowClient(client as never, 'b1', { windows: WINDOWS, ...opts });
  const call = (name: string, args: Record<string, unknown>) =>
    (wrapped.rpc as unknown as (n: string, a: unknown) => Promise<{ data: unknown }>)(name, {
      p_brand_id: 'b1',
      ...args,
    });
  return { client, wrapped, call, sent: () => rpc.mock.calls.map(([name]) => name) };
}

describe('insightsWindowClient', () => {
  it('answers fourteen reads from three', async () => {
    const { call, sent } = setup();
    const answers = await Promise.all([
      call('visible_prompt_stats_daily', CUR),
      call('visible_prompt_stats_daily', PREV),
      call('tracked_prompt_count_daily', CUR),
      call('tracked_prompt_count_daily', PREV),
      call('insights_platform_compare_daily', { ...BOTH, p_same_prompts: false }),
      call('insights_platform_compare_daily', { ...BOTH, p_same_prompts: true }),
      call('insights_change_drivers_daily', { ...BOTH, p_same_prompts: true }),
      call('competitor_aggregates_daily', CUR),
      call('competitor_aggregates_daily', PREV),
      call('share_of_voice_leads_daily', CUR),
      call('insights_topic_competitors_daily', CUR),
      call('insights_funnel_share_daily', CUR),
      call('insights_funnel_share_daily', PREV),
      call('insights_same_prompt_compare_daily', BOTH),
    ]);
    expect(answers.map((a) => a.data)).toEqual([
      'visible now',
      'visible before',
      5,
      0,
      'every prompt',
      'same prompts',
      'drivers',
      'rivals now',
      'rivals before',
      'leads',
      'topics',
      'funnel now',
      'funnel before',
      {
        complete: true,
        rank_complete: false,
        same_prompts: 7,
        new_prompts: 2,
        dropped_prompts: 3,
        cur: 'now',
        prev: 'before',
      },
    ]);
    expect(sent().sort()).toEqual([
      'insights_window_competitors_side_daily',
      'insights_window_competitors_side_daily',
      'insights_window_prompts_daily',
    ]);
  });

  it('sends the windows and filters with each pass', async () => {
    const { client, call } = setup({ models: ['gpt'], region: 'US' });
    await call('visible_prompt_stats_daily', { ...CUR, p_models: ['gpt'], p_region: 'US' });
    expect(client.rpc).toHaveBeenCalledWith('insights_window_prompts_daily', {
      p_brand_id: 'b1',
      ...BOTH,
      p_models: ['gpt'],
      p_region: 'US',
    });
  });

  it('asks for each window of the competitors beside the other', async () => {
    const { client, call } = setup({ models: ['gpt'], region: 'US' });
    await call('competitor_aggregates_daily', { ...CUR, p_models: ['gpt'], p_region: 'US' });
    const shared = { p_brand_id: 'b1', p_models: ['gpt'], p_region: 'US' };
    expect(client.rpc.mock.calls.map(([, args]) => args)).toEqual([
      {
        ...shared,
        ...CUR,
        p_other_from: PREV.p_day_from,
        p_other_to: PREV.p_day_to,
        p_current: true,
      },
      {
        ...shared,
        ...PREV,
        p_other_from: CUR.p_day_from,
        p_other_to: CUR.p_day_to,
        p_current: false,
      },
    ]);
  });

  it('reads both windows in one pass until the halves are there', async () => {
    const { call, sent } = setup({}, (name) =>
      name === 'insights_window_competitors_side_daily'
        ? { data: null, error: { code: 'PGRST202', message: 'no function' } }
        : { data: PASSES[name], error: null },
    );
    expect((await call('insights_same_prompt_compare_daily', BOTH)).data).toBe('same');
    expect(sent()).toEqual([
      'insights_window_competitors_side_daily',
      'insights_window_competitors_side_daily',
      'insights_window_competitors_daily',
    ]);
  });

  it.each([
    ['another window', 'visible_prompt_stats_daily', { ...CUR, p_day_from: '2026-12-01' }],
    ['another brand', 'visible_prompt_stats_daily', { ...CUR, p_brand_id: 'b2' }],
    ['a model', 'visible_prompt_stats_daily', { ...CUR, p_models: ['gpt'] }],
    ['a region', 'visible_prompt_stats_daily', { ...CUR, p_region: 'US' }],
    ['a topic', 'visible_prompt_stats_daily', { ...CUR, p_topic_id: 't1' }],
    ['a stage', 'visible_prompt_stats_daily', { ...CUR, p_intents: ['learn'] }],
    ['a platform', 'visible_prompt_stats_daily', { ...CUR, p_platform: 'gemini' }],
    ['the leads before', 'share_of_voice_leads_daily', PREV],
    [
      'the drivers of every prompt',
      'insights_change_drivers_daily',
      { ...BOTH, p_same_prompts: false },
    ],
    ['a read it does not hold', 'insights_kpi_series', CUR],
  ])('sends a call for %s on as it is', async (_what, name, args) => {
    const { client, call } = setup();
    expect((await call(name, args)).data).toBe(`own ${name}`);
    expect(client.rpc.mock.calls).toEqual([[name, { p_brand_id: 'b1', ...args }]]);
  });

  it.each([
    ['a topic', { topicId: 't1' }],
    ['a stage', { stage: 'learn' as never }],
    ['no window before', { windows: { ...WINDOWS, prev: null } }],
    [
      'an anchored 24 hours',
      {
        windows: {
          cur: { kind: 'range', from: 'a', to: 'b' },
          prev: { kind: 'range', from: 'c', to: 'a' },
          windowDays: 1,
        } as ComparisonWindows,
      },
    ],
  ])('leaves the client alone with %s', (_what, opts) => {
    const { client, wrapped } = setup(opts);
    expect(wrapped).toBe(client);
  });

  it('reads as before until the functions are there, asking for each once', async () => {
    const { call, sent } = setup({}, (name) =>
      name in PASSES
        ? { data: null, error: { code: 'PGRST202', message: 'no function' } }
        : { data: `own ${name}`, error: null },
    );
    const answers = await Promise.all([
      call('visible_prompt_stats_daily', CUR),
      call('visible_prompt_stats_daily', PREV),
    ]);
    expect(answers.map((a) => a.data)).toEqual([
      'own visible_prompt_stats_daily',
      'own visible_prompt_stats_daily',
    ]);
    expect(sent()).toEqual([
      'insights_window_prompts_daily',
      'visible_prompt_stats_daily',
      'visible_prompt_stats_daily',
    ]);
  });

  it('gives a failed pass as the error of the reads it holds, not a second try', async () => {
    const error = { code: '57014', message: 'statement timeout' };
    const { call, sent } = setup({}, () => ({ data: null, error }));
    expect(await call('competitor_aggregates_daily', CUR)).toEqual({ data: null, error });
    expect(sent()).toEqual([
      'insights_window_competitors_side_daily',
      'insights_window_competitors_side_daily',
    ]);
  });

  it('asks the own function when a pass holds nothing for the caller', async () => {
    const { call } = setup({}, (name) => ({
      data: name in PASSES ? null : `own ${name}`,
      error: null,
    }));
    expect((await call('tracked_prompt_count_daily', CUR)).data).toBe(
      'own tracked_prompt_count_daily',
    );
  });

  it('keeps the rest of the client', () => {
    const { client, wrapped } = setup();
    expect(wrapped.from('brands')).toBe(client);
  });
});
