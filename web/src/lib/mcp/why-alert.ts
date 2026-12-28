import { supabaseAdmin } from '@/lib/supabase/admin';
import type { McpAuthContext } from '@/lib/mcp-auth';
import { mayUseBrand } from '@/lib/mcp/data';
import type { Citation } from '@/types';
import { pageKey } from '@/lib/content/sources';
import { competitorDomainRows } from '@/lib/competitor-merge';
import { COMPETITOR_METRICS, changeWindowDays, type ChangeMetric } from '@/lib/change-alerts';
import {
  countChange,
  explainAlert,
  type PairCell,
  type PairCounts,
  type ReadAnswer,
  type WhyChange,
} from '@/lib/chat/why/change';
import type { WhyMetric } from '@/lib/chat/why/explain';
import {
  ExplainChangeInputError,
  LEFT_OUT_PLATFORMS,
  dayOf,
  daysBetween,
  explainChangeFor,
  hostOf,
  isoDay,
  onSite,
  readSiteChanges,
  siteOf,
  whyPeriods,
  type ExplainChangeOutput,
  type ExplainChangeParams,
  type ExplainChangeRefusal,
} from '@/lib/mcp/why';

/**
 * Why one sharp change happened (See why on Visibility › Overview, and the
 * same question typed by hand): explain_change for one row of
 * brand_change_alerts (00691), or for a competitor's number over the periods
 * a person names. The row gives the subject, metric, platform, days and
 * values, so an answer is about exactly what the person clicked; the counts
 * come from change_alert_cells (00752) and the answers behind them from
 * prompt_results, a few prompts' at a time, never their text. No model and
 * no engine query. The analysis is lib/chat/why/change.ts.
 *
 * Every id a model passes is checked with the brand and the workspace: a
 * change or a competitor of another brand reads as not found.
 */

/** The days before a change's window it is compared with (the daily check's). */
const BASE_DAYS = 28;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Prompts whose answers are read, those that moved most and those lost, and how many at a time. */
const READ_PROMPTS = 6;
const READ_BATCH = 4;
/** Answers of a batch and period read, newest first (PostgREST's max_rows). */
const READ_ROWS = 1000;
/** Cited own pages whose Site Audits are compared, at most. */
const AUDITED_PAGES = 10;

/** The metrics explain_change takes: the Why analysis's own, and the two only a sharp change has. */
export const CHANGE_ONLY_METRICS = ['negative_sentiment', 'citation_share'] as const;
export type ExplainMetric = WhyMetric | (typeof CHANGE_ONLY_METRICS)[number];

/** A sharp change's metric by explain_change's name for it; the rest have none. */
const CHANGE_METRIC: Partial<Record<ExplainMetric, ChangeMetric>> = {
  visibility_score: 'visibility',
  share_of_voice: 'share_of_voice',
  avg_position: 'average_position',
  negative_sentiment: 'negative_sentiment',
  citation_share: 'citation_share',
};

export interface ExplainAlertParams extends Omit<ExplainChangeParams, 'metric'> {
  metric: ExplainMetric;
  /** A row of brand_change_alerts: the metric and what isn't in `alertWithout` are the row's. */
  alertId?: string;
  /** What of that row the person took off the question: read over every platform, or other days. */
  alertWithout?: ('platform' | 'days')[];
  /** A tracked competitor whose number it is: its id or its name. */
  competitor?: string;
}

const NOT_FOUND_CHANGE: ExplainChangeRefusal = {
  ok: false,
  code: 'not_found',
  message: 'That change isn’t among this brand’s sharp changes any more.',
};

interface AlertRow {
  day: string;
  platform: string;
  competitor_id: string | null;
  metric: ChangeMetric;
  time_window: '3d' | '7d';
  current_value: number;
  baseline_value: number;
}
const ALERT_COLUMNS =
  'day, platform, competitor_id, metric, time_window, current_value, baseline_value';

/** The 28 days before a window. */
const before = (from: string) => ({
  from: isoDay(dayOf(from) - BASE_DAYS * DAY_MS),
  to: isoDay(dayOf(from) - DAY_MS),
});

/** explain_change: one sharp change or a competitor's number here, the brand's own as before (why.ts). */
export async function explainFor(
  auth: McpAuthContext,
  params: ExplainAlertParams,
  now = Date.now(),
): Promise<ExplainChangeOutput | ExplainChangeRefusal | null> {
  const { alertId, alertWithout, competitor, metric, ...own } = params;
  const brandOnly = () => explainChangeFor(auth, { ...own, metric: metric as WhyMetric }, now);
  const typed = CHANGE_METRIC[metric];
  const newMetric = (CHANGE_ONLY_METRICS as readonly string[]).includes(metric);
  // The brand's own number, over periods no sharp change has: the Why analysis answers it.
  if (!alertId && !competitor && !newMetric && !(typed && changeDays(params))) return brandOnly();

  if (!auth.organizationId) return null;
  const { data: brand } = await supabaseAdmin
    .from('brands')
    .select('id, name')
    .eq('id', params.brandId)
    .eq('organization_id', auth.organizationId)
    .maybeSingle();
  if (!brand || !(await mayUseBrand(auth, brand.id))) return null;
  const { data: rivals, error: rivalError } = await supabaseAdmin
    .from('competitors')
    .select('id, name, domain')
    .eq('brand_id', brand.id)
    .limit(1000);
  if (rivalError) throw new Error(`Could not read the competitors: ${rivalError.message}`);
  const tracked = (rivals ?? []) as Rival[];
  const scope: Scope = { orgId: auth.organizationId, brand, tracked, params };

  if (alertId) {
    const { data, error } = await supabaseAdmin
      .from('brand_change_alerts')
      .select(ALERT_COLUMNS)
      .eq('id', alertId)
      .eq('brand_id', brand.id)
      .eq('organization_id', auth.organizationId)
      .maybeSingle();
    if (error) throw new Error(`Could not read the change: ${error.message}`);
    const row = data as AlertRow | null;
    const rival = tracked.find((item) => item.id === row?.competitor_id) ?? null;
    if (!row || (row.competitor_id && !rival)) return NOT_FOUND_CHANGE;
    const window = changeWindowDays({ day: row.day, window: row.time_window });
    let periods: Periods = { a: before(window.from), b: window };
    if (alertWithout && alertWithout.length > 0) {
      // Not the row any more, but its subject and metric over what the person left.
      if (alertWithout.includes('days')) {
        const typed = periodsOf(params, now);
        if ('ok' in typed) return typed;
        periods = typed;
      }
      const platforms = alertWithout.includes('platform') ? null : [row.platform];
      const cells = await readCells(scope, periods, rival, platforms);
      return analyse(scope, { row: null, rival, metric: row.metric, periods, cells });
    }
    // The row says its values whatever else can be read.
    const cells = await readCells(scope, periods, rival, [row.platform]).catch((error: unknown) => {
      console.error('[mcp/why-alert] could not read the change’s counts:', error);
      return null;
    });
    return analyse(scope, { row, rival, metric: row.metric, periods, cells });
  }

  const wanted = competitor?.trim().toLowerCase();
  const rival = wanted
    ? (tracked.find((item) => item.id === competitor) ??
      tracked.find((item) => item.name.trim().toLowerCase() === wanted) ??
      null)
    : null;
  if (wanted && !rival) {
    return {
      ok: false,
      code: 'not_found',
      message: 'That competitor isn’t tracked for this brand.',
    };
  }
  // "Visibility" said of a competitor is the score, the one kept for competitors.
  const change = typed ?? (rival && metric === 'visibility' ? 'visibility' : undefined);
  if (!change || (rival && !COMPETITOR_METRICS.includes(change))) {
    return {
      ok: false,
      code: 'invalid_input',
      message:
        'A competitor’s change is kept for visibility_score, share_of_voice and citation_share only.',
    };
  }
  const periods = periodsOf(params, now);
  if ('ok' in periods) return periods;
  const rows = changeDays(params) ? await alertsOn(scope, change, rival, periods) : [];
  // Their own number, and no such change found: the Why analysis tells more of it.
  if (!rival && !newMetric && rows.length === 0) return brandOnly();
  const cells = await readCells(scope, periods, rival, null);
  const platforms = [...new Set(cells.cells.map((cell) => cell.platform))];
  const row = platforms.length === 1 ? rows.find((item) => item.platform === platforms[0]) : null;
  if (!rival && !newMetric && !row) return brandOnly();
  return analyse(scope, { row: row ?? null, rival, metric: change, periods, cells });
}

/** The periods named, or the last 7 days against the 7 before; a refusal in words. */
function periodsOf(params: ExplainAlertParams, now: number): Periods | ExplainChangeRefusal {
  try {
    const { a, b } = whyPeriods(params, now);
    return { a, b };
  } catch (err) {
    if (!(err instanceof ExplainChangeInputError)) throw err;
    return { ok: false, code: 'invalid_input', message: err.message };
  }
}

/** Periods a sharp change could have: 3 or 7 days against the 28 before. */
function changeDays(params: Pick<ExplainAlertParams, 'periods'>): '3d' | '7d' | null {
  const { a, b } = params.periods ?? {};
  if (!a?.from || !a.to || !b?.from || !b.to) return null;
  const days = daysBetween(b.from, b.to) + 1;
  if (days !== 3 && days !== 7) return null;
  const base = before(b.from);
  return a.from.slice(0, 10) === base.from && a.to.slice(0, 10) === base.to ? `${days}d` : null;
}

interface Rival {
  id: string;
  name: string;
  domain: string | null;
}
interface Scope {
  orgId: string;
  brand: { id: string; name: string };
  tracked: Rival[];
  params: ExplainAlertParams;
}
type Periods = { a: { from: string; to: string }; b: { from: string; to: string } };

/** The day's sharp changes of a subject's metric, one a platform. */
async function alertsOn(
  { orgId, brand, params }: Scope,
  metric: ChangeMetric,
  rival: { id: string } | null,
  periods: Periods,
): Promise<AlertRow[]> {
  // The rows count every location and topic.
  if (params.region || params.topicId) return [];
  let query = supabaseAdmin
    .from('brand_change_alerts')
    .select(ALERT_COLUMNS)
    .eq('brand_id', brand.id)
    .eq('organization_id', orgId)
    .eq('day', periods.b.to)
    .eq('metric', metric)
    .eq('time_window', changeDays({ periods })!);
  query = rival ? query.eq('competitor_id', rival.id) : query.is('competitor_id', null);
  const { data, error } = await query.limit(50);
  if (error) throw new Error(`Could not read the changes: ${error.message}`);
  return (data ?? []) as AlertRow[];
}

interface RpcPair {
  prompt_id: string;
  platform: string;
  region: string;
  period: 'a' | 'b';
  [count: string]: string | number | null;
}

interface ReadCells {
  cells: PairCell[];
  /** The first day compared, when a competitor was added later than the period's start. */
  trackedFrom: string | null;
  complete: boolean;
  lastAt: string | null;
}

const n = (value: unknown) => Number(value) || 0;
const countsOf = (row: RpcPair): PairCounts => ({
  runs: n(row.runs),
  answers: n(row.answers),
  brand: {
    mentions: n(row.mentions),
    mentionAnswers: n(row.mention_answers),
    citationAnswers: n(row.citation_answers),
    sumInvPosition: n(row.sum_inv_position),
    positionCount: n(row.position_count),
    citations: n(row.citations),
    sumPosition: n(row.sum_position),
    negative: n(row.negative),
  },
  rival: {
    mentions: n(row.rival_mentions),
    mentionAnswers: n(row.rival_mention_answers),
    citationAnswers: n(row.rival_citation_answers),
    sumInvPosition: n(row.rival_sum_inv_position),
    positionCount: n(row.rival_position_count),
    citations: n(row.rival_citations),
  },
  allMentions: n(row.all_mentions),
  citationLinks: n(row.citation_links),
});

async function readCells(
  { brand, params }: Scope,
  periods: Periods,
  rival: { id: string } | null,
  platforms: string[] | null,
): Promise<ReadCells> {
  const models = (params.model ?? '')
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean);
  // A row counts every location and topic of its platform.
  const typed = platforms === null;
  const { data, error } = await supabaseAdmin.rpc('change_alert_cells', {
    p_brand_id: brand.id,
    p_a_from: periods.a.from,
    p_a_to: periods.a.to,
    p_b_from: periods.b.from,
    p_b_to: periods.b.to,
    p_competitor_id: rival?.id ?? null,
    p_platforms: platforms,
    p_models: models.length > 0 ? models : null,
    p_region: typed ? (params.region ?? null) : null,
    p_topic_id: typed ? (params.topicId ?? null) : null,
  });
  if (error) throw new Error(`Could not read the tracking counts: ${error.message}`);
  const read = (data ?? {}) as {
    a_from?: string;
    complete?: boolean;
    last_at?: string | null;
    cells?: RpcPair[];
  };
  const cells = new Map<string, PairCell>();
  for (const row of read.cells ?? []) {
    if (LEFT_OUT_PLATFORMS.has(row.platform)) continue;
    const key = [row.prompt_id, row.platform, row.region].join('|');
    const cell = cells.get(key) ?? {
      key,
      promptId: row.prompt_id,
      platform: row.platform,
      a: null,
      b: null,
    };
    cell[row.period] = countsOf(row);
    cells.set(key, cell);
  }
  return {
    cells: [...cells.values()],
    trackedFrom: read.a_from && read.a_from > periods.a.from ? read.a_from : null,
    complete: read.complete !== false,
    lastAt: read.last_at ?? null,
  };
}

async function analyse(
  scope: Scope,
  input: {
    row: AlertRow | null;
    rival: Rival | null;
    metric: ChangeMetric;
    periods: Periods;
    cells: ReadCells | null;
  },
): Promise<ExplainChangeOutput> {
  const { brand, params } = scope;
  const { row, rival, metric, periods, cells } = input;
  const list = cells?.cells ?? [];
  const platforms = [...new Set(list.map((cell) => cell.platform))].sort();
  const counts = countChange({
    metric,
    kind: rival ? 'competitor' : 'brand',
    cells: list,
    row: row && { baseline: n(row.baseline_value), current: n(row.current_value) },
    platform: row?.platform ?? (platforms.length === 1 ? platforms[0] : null),
    trackedFrom: cells?.trackedFrom ?? null,
  });
  // Only the row could be read (an older database, or a plan without this platform's models).
  if (row && list.length === 0) {
    counts.change.verdict = 'no_detail';
    counts.change.all_prompts = null;
  }

  const picked = [
    ...new Map(
      [...counts.moved.slice(0, READ_PROMPTS), ...counts.lost.slice(0, READ_PROMPTS)].map(
        (prompt) => [`${prompt.promptId}|${prompt.slug}`, prompt],
      ),
    ).values(),
  ];
  const none = { answers: [] as ReadAnswer[], whole: new Set<string>(), ownUrls: [] as string[] };
  // What the card adds to the counts: without it, the counts stand.
  const [words, read] = await Promise.all([
    promptWords(brand.id, [...new Set(picked.map((prompt) => prompt.promptId))]),
    readAnswers(scope, picked, periods, rival).catch((error: unknown) => {
      console.error('[mcp/why-alert] could not read the answers:', error);
      return none;
    }),
  ]);
  const site: WhyChange['site'] = rival
    ? []
    : await readSiteChanges(brand.id, read.ownUrls.slice(0, AUDITED_PAGES), periods).then(
        (changes) => changes.map(({ url, direction, signals }) => ({ url, direction, signals })),
        (error: unknown) => {
          console.error('[mcp/why-alert] could not read the site’s changes:', error);
          return [];
        },
      );
  const analysis = explainAlert({
    counts,
    subject: rival ? { kind: 'competitor', name: rival.name } : { kind: 'brand', name: brand.name },
    periodA: periods.a,
    periodB: periods.b,
    words,
    answers: read.answers,
    whole: read.whole,
    site,
  });
  return {
    analysis,
    scope: {
      brand: brand.name,
      engines: row ? [row.platform] : platforms,
      region: row ? null : (params.region ?? null),
      topic: null,
    },
    runs_compared: counts.runs,
    complete: cells?.complete !== false,
    data_as_of: cells?.lastAt ?? null,
  };
}

/** Some of the brand's prompts in their words. */
async function promptWords(brandId: string, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  // prompts has no brand_id: its set names the brand.
  const { data, error } = await supabaseAdmin
    .from('prompts')
    .select('id, text, prompt_sets!inner(brand_id)')
    .eq('prompt_sets.brand_id', brandId)
    .in('id', ids);
  if (error) throw new Error(`Could not read the prompts: ${error.message}`);
  return new Map(((data ?? []) as { id: string; text: string }[]).map((row) => [row.id, row.text]));
}

/** Whom the picked prompts' answers name and what they cite, in both periods; a batch cut short isn't whole. */
async function readAnswers(
  { brand, tracked }: Scope,
  picked: { promptId: string; slug: string }[],
  periods: Periods,
  rival: Rival | null,
): Promise<{ answers: ReadAnswer[]; whole: Set<string>; ownUrls: string[] }> {
  const answers: ReadAnswer[] = [];
  const whole = new Set(picked.map((prompt) => `${prompt.promptId}|${prompt.slug}`));
  const ownUrls = new Map<string, string>();
  if (picked.length === 0) return { answers, whole, ownUrls: [] };
  const [domains, brandDomains] = await Promise.all([
    competitorDomainRows(supabaseAdmin, brand.id),
    supabaseAdmin.from('brand_domains').select('domain').eq('brand_id', brand.id),
  ]);
  const sites = (rows: { domain: string | null }[] | null) =>
    (rows ?? []).map((row) => siteOf(row.domain)).filter((site): site is string => !!site);
  const ownSites = sites(brandDomains.data as { domain: string }[] | null);
  const rivalSites = sites(domains.data);
  const subjectSites = rival ? sites([rival]) : ownSites;
  // An answer keeps a deleted competitor's name: only those tracked today are named.
  const names = new Set(tracked.map((item) => item.name));
  const trackedSites = tracked.map((item) => ({ name: item.name, sites: sites([item]) }));

  const prompts = [...new Set(picked.map((prompt) => prompt.promptId))];
  const platforms = [...new Set(picked.map((prompt) => prompt.slug))];
  for (let i = 0; i < prompts.length; i += READ_BATCH) {
    const batch = prompts.slice(i, i + READ_BATCH);
    await Promise.all(
      (['a', 'b'] as const).map(async (period) => {
        const { data, error } = await supabaseAdmin
          .from('prompt_results')
          .select(
            'id, prompt_id, platform, created_at, citations, competitor_mentions, mention_count, mention_position',
          )
          .eq('brand_id', brand.id)
          .in('prompt_id', batch)
          .in('platform', platforms)
          .gte('created_at', `${periods[period].from}T00:00:00Z`)
          .lt('created_at', new Date(dayOf(periods[period].to) + DAY_MS).toISOString())
          .order('created_at', { ascending: false })
          .range(0, READ_ROWS - 1);
        if (error) throw new Error(error.message);
        const rows = (data ?? []) as {
          id: string;
          prompt_id: string;
          platform: string;
          created_at: string;
          citations: Citation[] | null;
          competitor_mentions: { name: string; mention_count: number }[] | null;
          mention_count: number | null;
          mention_position: number | null;
        }[];
        if (rows.length === READ_ROWS) {
          for (const prompt of picked) {
            if (batch.includes(prompt.promptId)) whole.delete(`${prompt.promptId}|${prompt.slug}`);
          }
        }
        for (const row of rows) {
          const hosts = (row.citations ?? []).flatMap((citation) =>
            typeof citation?.url === 'string' ? (hostOf(citation.url) ?? []) : [],
          );
          answers.push({
            id: row.id,
            promptId: row.prompt_id,
            slug: row.platform,
            date: row.created_at.slice(0, 10),
            period,
            named: n(row.mention_count) > 0,
            position: row.mention_position ?? null,
            rivals: [
              ...new Set(
                (row.competitor_mentions ?? [])
                  .filter((item) => n(item.mention_count) > 0 && names.has(item.name))
                  .map((item) => item.name),
              ),
            ],
            citedRivals: trackedSites
              .filter((item) => hosts.some((host) => onSite(host, item.sites)))
              .map((item) => item.name),
            pages: (row.citations ?? []).flatMap((citation) => {
              // The page, not the passage a platform links to in it (#:~:text=…).
              const url = typeof citation?.url === 'string' ? citation.url.split('#')[0] : null;
              const host = url ? hostOf(url) : null;
              if (!url || !host) return [];
              const key = pageKey(url) ?? url;
              const owner = onSite(host, ownSites)
                ? ('you' as const)
                : onSite(host, rivalSites)
                  ? ('competitor' as const)
                  : ('other' as const);
              if (owner === 'you' && !ownUrls.has(key)) ownUrls.set(key, url);
              return [{ key, url, owner, subject: onSite(host, subjectSites) }];
            }),
          });
        }
      }),
    );
  }
  return { answers, whole, ownUrls: [...ownUrls.values()] };
}
