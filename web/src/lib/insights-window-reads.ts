import type { ComparisonWindows } from '@/lib/insights-windows';
import type { FunnelStage } from '@/lib/funnel-stages';
import { timed } from '@/lib/perf/read-timing';
import type { dbClient } from '@/lib/supabase/scoped';

/**
 * Overview's window reads in two passes (00726).
 *
 * Its sections each call their own *_daily function, and fourteen of those
 * calls add up the same rollup rows, over the window and the one before it.
 * insights_window_prompts_daily and insights_window_competitors_daily answer
 * them all from one pass each. The competitors' pass is the longer one, so it
 * is read as its two windows side by side (insights_window_competitors_side_daily,
 * 00727) and put together here. The sections stay as they are: this client
 * answers a covered call from the pass that holds it, when the call asks for
 * exactly the page's windows and filters, and sends every other call on.
 */

type Client = Awaited<ReturnType<typeof dbClient>>;
type Args = Record<string, unknown>;
type Result = { data: unknown; error: { code?: string; message: string } | null };
type Pass = 'insights_window_prompts_daily' | 'insights_window_competitors_daily';

/** Before 00726 is applied. */
const MISSING_FUNCTION = new Set(['PGRST202', '42883']);

/** A window's half of the competitors' pass (00727); the current one holds leads and topics too. */
type CompetitorSide = {
  competitors: unknown;
  funnel: unknown;
  leads?: unknown;
  topics?: unknown;
  same_prompts: {
    complete: boolean;
    rank_complete: boolean;
    /** Prompts answered in this window: in the other one too, and only here. */
    both: number;
    only: number;
    side: unknown;
  };
};

/** The two windows' halves as insights_window_competitors_daily gives them. */
function joinSides(cur: CompetitorSide, prev: CompetitorSide) {
  const [now, before] = [cur.same_prompts, prev.same_prompts];
  return {
    competitors: { cur: cur.competitors, prev: prev.competitors },
    funnel: { cur: cur.funnel, prev: prev.funnel },
    leads: cur.leads,
    topics: cur.topics,
    same_prompts: {
      complete: now.complete && before.complete,
      rank_complete: now.rank_complete && before.rank_complete,
      same_prompts: now.both,
      new_prompts: now.only,
      dropped_prompts: before.only,
      cur: now.side,
      prev: before.side,
    },
  };
}

/** One window's reads (p_day_from, p_day_to): the pass, and the key it holds `win` under. */
const WINDOW_READS: Record<string, { pass: Pass; path: (win: 'cur' | 'prev') => string[] | null }> =
  {
    visible_prompt_stats_daily: {
      pass: 'insights_window_prompts_daily',
      path: (win) => ['visible', win],
    },
    tracked_prompt_count_daily: {
      pass: 'insights_window_prompts_daily',
      path: (win) => ['tracked', win],
    },
    competitor_aggregates_daily: {
      pass: 'insights_window_competitors_daily',
      path: (win) => ['competitors', win],
    },
    insights_funnel_share_daily: {
      pass: 'insights_window_competitors_daily',
      path: (win) => ['funnel', win],
    },
    share_of_voice_leads_daily: {
      pass: 'insights_window_competitors_daily',
      path: (win) => (win === 'cur' ? ['leads'] : null),
    },
    insights_topic_competitors_daily: {
      pass: 'insights_window_competitors_daily',
      path: (win) => (win === 'cur' ? ['topics'] : null),
    },
  };

/** The two windows' comparisons (p_cur_*, p_prev_*); p_same_prompts is on by default. */
const COMPARE_READS: Record<string, { pass: Pass; path: (same: boolean) => string[] | null }> = {
  insights_platform_compare_daily: {
    pass: 'insights_window_prompts_daily',
    path: (same) => [same ? 'platforms_same' : 'platforms'],
  },
  insights_change_drivers_daily: {
    pass: 'insights_window_prompts_daily',
    path: (same) => (same ? ['drivers'] : null),
  },
  insights_same_prompt_compare_daily: {
    pass: 'insights_window_competitors_daily',
    path: () => ['same_prompts'],
  },
};

const at = (value: unknown, path: string[]): unknown =>
  path.reduce<unknown>((v, key) => (v as Args | null | undefined)?.[key], value);

/**
 * `client`, with the covered reads answered from the two passes. `client`
 * itself when the page isn't on whole days with a window before them, or is
 * narrowed to a topic or a funnel stage (its few prompts are read by index).
 */
export function insightsWindowClient(
  client: Client,
  brandId: string,
  opts: {
    windows: ComparisonWindows;
    models?: string[];
    region?: string;
    topicId?: string;
    stage?: FunnelStage;
  },
): Client {
  const { cur, prev } = opts.windows;
  if (opts.topicId || opts.stage || cur.kind !== 'days' || prev?.kind !== 'days') return client;
  const { dayFrom: curFrom, dayTo: curTo } = cur.days;
  const { dayFrom: prevFrom, dayTo: prevTo } = prev.days;
  if (!curFrom || !curTo || !prevFrom || !prevTo) return client;

  const region = opts.region || undefined;
  const models = JSON.stringify(opts.models ?? null);
  const whole = async (pass: Pass): Promise<Result> => {
    const { data, error } = await client.rpc(pass, {
      p_brand_id: brandId,
      p_cur_from: curFrom,
      p_cur_to: curTo,
      p_prev_from: prevFrom,
      p_prev_to: prevTo,
      p_models: opts.models,
      p_region: region,
    });
    return { data, error };
  };
  const side = (win: 'cur' | 'prev') => {
    const [own, other] = win === 'cur' ? [cur.days, prev.days] : [prev.days, cur.days];
    return timed(`insights_window_competitors_${win}`, async () =>
      client.rpc('insights_window_competitors_side_daily', {
        p_brand_id: brandId,
        p_day_from: own.dayFrom as string,
        p_day_to: own.dayTo as string,
        p_other_from: other.dayFrom as string,
        p_other_to: other.dayTo as string,
        p_models: opts.models,
        p_region: region,
        p_current: win === 'cur',
      }),
    );
  };
  const competitors = async (): Promise<Result> => {
    const [now, before] = await Promise.all([side('cur'), side('prev')]);
    const error = now.error ?? before.error;
    // Before 00727 is applied: both windows in one pass.
    if (error && MISSING_FUNCTION.has(error.code))
      return whole('insights_window_competitors_daily');
    if (error) return { data: null, error };
    if (!now.data || !before.data) return { data: null, error: null };
    return {
      data: joinSides(now.data as CompetitorSide, before.data as CompetitorSide),
      error: null,
    };
  };
  const passes = new Map<Pass, Promise<Result>>();
  // Sent with the first section that needs it, then shared.
  const read = (pass: Pass): Promise<Result> => {
    let sent = passes.get(pass);
    if (!sent) {
      sent = timed(pass, () =>
        pass === 'insights_window_competitors_daily' ? competitors() : whole(pass),
      );
      passes.set(pass, sent);
    }
    return sent;
  };

  /** The pass and key that answer this call, or null when it asks for anything else. */
  const covered = (name: string, args: Args): { pass: Pass; path: string[] } | null => {
    if (
      args.p_brand_id !== brandId ||
      args.p_topic_id ||
      args.p_intents ||
      args.p_platform ||
      (args.p_region || undefined) !== region ||
      JSON.stringify(args.p_models ?? null) !== models
    )
      return null;
    const one = Object.hasOwn(WINDOW_READS, name) ? WINDOW_READS[name] : null;
    if (one) {
      const isWindow = (from: string, to: string) =>
        args.p_day_from === from && args.p_day_to === to;
      const win = isWindow(curFrom, curTo) ? 'cur' : isWindow(prevFrom, prevTo) ? 'prev' : null;
      const path = win && one.path(win);
      return path ? { pass: one.pass, path } : null;
    }
    const both = Object.hasOwn(COMPARE_READS, name) ? COMPARE_READS[name] : null;
    if (
      both &&
      args.p_cur_from === curFrom &&
      args.p_cur_to === curTo &&
      args.p_prev_from === prevFrom &&
      args.p_prev_to === prevTo
    ) {
      const path = both.path(args.p_same_prompts !== false);
      return path ? { pass: both.pass, path } : null;
    }
    return null;
  };

  const own = (name: string, args: Args, rest: unknown[]) =>
    (client.rpc as (...a: unknown[]) => PromiseLike<Result>).call(client, name, args, ...rest);
  const rpc = (name: string, args: Args = {}, ...rest: unknown[]) => {
    const hit = rest.length === 0 ? covered(name, args) : null;
    if (!hit) return own(name, args, rest);
    return read(hit.pass).then((res): Result | PromiseLike<Result> => {
      // Not applied yet, or nothing for this caller: the section's own read answers.
      if (res.error && MISSING_FUNCTION.has(res.error.code ?? '')) return own(name, args, rest);
      if (res.error) return res;
      const data = at(res.data, hit.path);
      return data === undefined ? own(name, args, rest) : { data, error: null };
    });
  };
  return new Proxy(client, {
    get: (target, key) => {
      if (key === 'rpc') return rpc;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
