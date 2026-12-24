// The Ansvisor Tableau connector's logic, free of the Tableau SDK so that
// `node --test` can check it: which request each table makes, how the API's
// JSON becomes Tableau rows, the date window and the 429 retry.
//
// The connector reads three endpoints of the Public Metrics API
// (docs/api-reference/metrics.mdx), one request each:
//   visibility-trend      → "Daily visibility"
//   competitor-comparison → "Competitor comparison" and "Share of voice by platform"
//   citations             → "Citations by domain"

export const DEFAULT_BASE_URL = 'https://app.ansvisor.com';
export const DEFAULT_DAYS = 90;
export const MAX_DAYS = 730;
export const MAX_RETRIES = 3;
/** The API's limit is per minute; the handler sandbox can't read Retry-After, so it waits this long. */
export const FALLBACK_RETRY_SECONDS = 60;
/** The most rows /api/v1/citations returns in `top_domains`. */
export const CITATION_LIMIT = 200;

/** Tableau column data types (the SDK's DataType values). */
const T = { string: 'string', int: 'int', float: 'float', bool: 'bool', date: 'date' };

const windowColumns = [
  { id: 'date_from', alias: 'Date from', dataType: T.date },
  { id: 'date_to', alias: 'Date to', dataType: T.date },
];
const brandColumns = [
  { id: 'brand_id', alias: 'Brand ID', dataType: T.string },
  { id: 'brand_name', alias: 'Brand', dataType: T.string },
];

/** Every table the connector creates, by id. `name` is what Tableau shows. */
export const TABLES = {
  visibility_trend: {
    name: 'Daily visibility',
    columns: [
      ...brandColumns,
      { id: 'date', alias: 'Date', dataType: T.date },
      { id: 'ai_visibility_score', alias: 'AI Visibility Score', dataType: T.float },
      { id: 'answers', alias: 'Answers', dataType: T.int },
      { id: 'total_mentions', alias: 'Mentions', dataType: T.int },
      { id: 'total_citations', alias: 'Citations', dataType: T.int },
    ],
  },
  competitor_comparison: {
    name: 'Competitor comparison',
    columns: [
      ...brandColumns,
      ...windowColumns,
      { id: 'name', alias: 'Name', dataType: T.string },
      { id: 'is_brand', alias: 'Is brand', dataType: T.bool },
      { id: 'competitor_id', alias: 'Competitor ID', dataType: T.string },
      { id: 'competitor_type', alias: 'Competitor type', dataType: T.string },
      { id: 'ai_visibility_score', alias: 'AI Visibility Score', dataType: T.float },
      { id: 'total_mentions', alias: 'Mentions', dataType: T.int },
      { id: 'share_of_mentions_pct', alias: 'Share of mentions %', dataType: T.float },
      { id: 'total_citations', alias: 'Citations', dataType: T.int },
      { id: 'appearance_count', alias: 'Answers appearing in', dataType: T.int },
      { id: 'visible_prompts', alias: 'Prompts visible in', dataType: T.int },
      { id: 'prompt_count', alias: 'Prompts with answers', dataType: T.int },
      { id: 'overall_sov_pct', alias: 'Share of voice %', dataType: T.float },
    ],
  },
  share_of_voice_by_platform: {
    name: 'Share of voice by platform',
    columns: [
      ...brandColumns,
      ...windowColumns,
      { id: 'platform', alias: 'Platform', dataType: T.string },
      { id: 'model_used', alias: 'Model', dataType: T.string },
      { id: 'brand_mentions', alias: 'Brand mentions', dataType: T.int },
      { id: 'competitor_mentions', alias: 'Competitor mentions', dataType: T.int },
      { id: 'sov_pct', alias: 'Share of voice %', dataType: T.float },
    ],
  },
  citation_domains: {
    name: 'Citations by domain',
    columns: [
      ...brandColumns,
      ...windowColumns,
      { id: 'domain', alias: 'Domain', dataType: T.string },
      { id: 'category', alias: 'Category', dataType: T.string },
      { id: 'total_citations', alias: 'Citations', dataType: T.int },
      { id: 'results_citing', alias: 'Answers citing', dataType: T.int },
      { id: 'usage_pct', alias: 'Usage %', dataType: T.float },
      { id: 'models', alias: 'Platforms', dataType: T.string },
    ],
  },
};

/** One request per source; each source fills one or more tables. */
export const SOURCES = {
  visibility_trend: {
    path: '/api/v1/visibility-trend',
    query: { granularity: 'day' },
    tables: ['visibility_trend'],
  },
  competitor_comparison: {
    path: '/api/v1/competitor-comparison',
    query: {},
    tables: ['competitor_comparison', 'share_of_voice_by_platform'],
  },
  citations: {
    path: '/api/v1/citations',
    query: { source_filter: 'all', limit: String(CITATION_LIMIT) },
    tables: ['citation_domains'],
  },
};

/** `https://x.com/` → `https://x.com`. Throws on anything that isn't an http(s) address. */
export function normalizeBaseUrl(value) {
  const text = String(value ?? '').trim() || DEFAULT_BASE_URL;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`Not a web address: ${text}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Use an http(s) address, not ${url.protocol}`);
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** The trimmed key, or an error a person can act on. OAuth tokens (ans_oat_) are not API keys. */
export function checkApiKey(value) {
  const key = String(value ?? '').trim();
  if (!key) throw new Error('Enter your Ansvisor API key (ans_…).');
  if (key.startsWith('ans_oat_') || !key.startsWith('ans_')) {
    throw new Error(
      'Not an Ansvisor API key: use a key from Settings › MCP & API Keys; it starts with ans_.',
    );
  }
  return key;
}

const isoDay = (date) => date.toISOString().slice(0, 10);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The date window of a refresh, in UTC. With `days` it is the last `days`
 * days ending today, worked out again at every refresh; with `dateFrom` and
 * `dateTo` it is that fixed range.
 */
export function dateWindow(settings, now = new Date()) {
  if (settings.dateFrom || settings.dateTo) {
    const { dateFrom, dateTo } = settings;
    if (!DAY_RE.test(dateFrom ?? '') || !DAY_RE.test(dateTo ?? '')) {
      throw new Error('Dates must be YYYY-MM-DD.');
    }
    if (dateFrom > dateTo) throw new Error('The start date is after the end date.');
    return { date_from: dateFrom, date_to: dateTo };
  }
  const days = Number(settings.days ?? DEFAULT_DAYS);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new Error(`Days must be a whole number from 1 to ${MAX_DAYS}.`);
  }
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(to.getTime() - (days - 1) * 86_400_000);
  return { date_from: isoDay(from), date_to: isoDay(to) };
}

/** The full request URL for one source. */
export function requestUrl(data, now = new Date()) {
  const source = SOURCES[data.source];
  if (!source) throw new Error(`Unknown source: ${data.source}`);
  if (!data.brandId) throw new Error('Pick a brand.');
  const params = new URLSearchParams({
    brand_id: data.brandId,
    ...dateWindow(data, now),
    ...source.query,
  });
  return `${normalizeBaseUrl(data.baseUrl)}${source.path}?${params}`;
}

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const int = (v) => (v === null || v === undefined || v === '' ? null : Math.round(Number(v)));
const text = (v) => (v === null || v === undefined ? null : String(v));
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Brand and, for whole-window tables, the window: the same on every row. */
function rowContext(data, now) {
  return {
    brand: { brand_id: text(data.brandId), brand_name: text(data.brandName) },
    window: dateWindow(data, now),
  };
}

const mappers = {
  visibility_trend(json, { brand }) {
    return {
      visibility_trend: (json.buckets ?? []).map((b) => ({
        ...brand,
        date: text(b.date),
        ai_visibility_score: num(b.ai_visibility_score),
        answers: int(b.result_count),
        total_mentions: int(b.total_mentions),
        total_citations: int(b.total_citations),
      })),
    };
  },

  competitor_comparison(json, { brand, window }) {
    const b = json.brand ?? {};
    const sov = json.share_of_voice ?? {};
    const entities = [
      {
        name: text(b.name),
        is_brand: true,
        competitor_id: null,
        competitor_type: null,
        source: b,
        overall_sov_pct: num(sov.overall_sov_pct),
      },
      ...(json.competitors ?? []).map((c) => ({
        name: text(c.name),
        is_brand: false,
        competitor_id: text(c.competitor_id),
        competitor_type: text(c.type),
        source: c,
        overall_sov_pct: null,
      })),
    ];
    const allMentions = entities.reduce(
      (sum, e) => sum + (Number(e.source.total_mentions) || 0),
      0,
    );
    return {
      competitor_comparison: entities.map(({ source, ...e }) => ({
        ...brand,
        ...window,
        name: e.name,
        is_brand: e.is_brand,
        competitor_id: e.competitor_id,
        competitor_type: e.competitor_type,
        ai_visibility_score: num(source.ai_visibility_score),
        total_mentions: int(source.total_mentions),
        share_of_mentions_pct: pct(Number(source.total_mentions) || 0, allMentions),
        total_citations: int(source.total_citations),
        appearance_count: int(source.appearance_count),
        visible_prompts: int(source.visible_prompts),
        prompt_count: int(source.prompt_count),
        overall_sov_pct: e.overall_sov_pct,
      })),
      share_of_voice_by_platform: (sov.by_platform ?? []).map((p) => ({
        ...brand,
        ...window,
        platform: text(p.platform),
        model_used: text(p.model_used),
        brand_mentions: int(p.brand_mentions),
        competitor_mentions: int(p.competitor_mentions),
        sov_pct: num(p.sov_pct),
      })),
    };
  },

  citations(json, { brand, window }) {
    return {
      citation_domains: (json.top_domains ?? []).map((d) => ({
        ...brand,
        ...window,
        domain: text(d.domain),
        category: text(d.category),
        total_citations: int(d.total_citations),
        results_citing: int(d.results_citing),
        usage_pct: num(d.usage_pct),
        models: Array.isArray(d.models) ? d.models.join(', ') : null,
      })),
    };
  },
};

/**
 * One API response → the tables it fills: `[{ id, name, columns, rows }]`.
 * Every row carries exactly the table's column ids.
 */
export function mapResponse(data, json, now = new Date()) {
  const source = SOURCES[data.source];
  if (!source) throw new Error(`Unknown source: ${data.source}`);
  if (!json || typeof json !== 'object') throw new Error('The Ansvisor API sent no JSON.');
  const rowsByTable = mappers[data.source](json, rowContext(data, now));
  return source.tables.map((id) => ({ id, ...TABLES[id], rows: rowsByTable[id] }));
}

/**
 * The connector's handler inputs, one per source: what the app hands to
 * Tableau. Nothing secret goes in here: Tableau may save it in the workbook.
 */
export function handlerInputs(settings) {
  const base = {
    baseUrl: normalizeBaseUrl(settings.baseUrl),
    brandId: String(settings.brandId ?? '').trim(),
    brandName: String(settings.brandName ?? '').trim(),
  };
  if (!base.brandId) throw new Error('Pick a brand.');
  const range =
    settings.dateFrom || settings.dateTo
      ? { dateFrom: settings.dateFrom, dateTo: settings.dateTo }
      : { days: Number(settings.days ?? DEFAULT_DAYS) };
  dateWindow(range); // throws on a bad range before anything is sent
  return Object.keys(SOURCES).map((source) => ({
    fetcher: 'AnsvisorFetcher',
    parser: 'AnsvisorParser',
    data: { source, ...base, ...range },
  }));
}

/**
 * The HTTP status in an error thrown by the SDK's FetchUtils.fetchJson
 * ("fetchJson: unexpected response. [status]: 429, …"), or a `status` field.
 */
export function statusOf(error) {
  if (typeof error?.status === 'number') return error.status;
  const match = String(error?.message ?? error).match(/\[status\]:\s*(\d{3})/);
  return match ? Number(match[1]) : null;
}

/** Seconds from a Retry-After header value (seconds or an HTTP date), or the fallback. */
export function retryAfterSeconds(value, now = Date.now()) {
  if (value === undefined || value === null || value === '') return FALLBACK_RETRY_SECONDS;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(Math.max(Math.ceil(seconds), 1), 300);
  const at = Date.parse(String(value));
  if (Number.isFinite(at)) return Math.min(Math.max(Math.ceil((at - now) / 1000), 1), 300);
  return FALLBACK_RETRY_SECONDS;
}

const messages = {
  400: 'The Ansvisor API rejected the request (400). Check the brand and the dates.',
  401: 'The Ansvisor API key was refused (401). It may be revoked: create a new one in Settings › MCP & API Keys.',
  404: 'Brand not found (404). The key cannot read this brand: pick it again from the list.',
  429: 'The Ansvisor API key made too many requests (429), and the retries ran out. Try again in a minute.',
};

/**
 * Runs `request` and, when it fails with 429, waits and tries again, up to
 * MAX_RETRIES times. `request` throws an error with a status (see statusOf);
 * the wait is `retryAfter(error)` seconds, or FALLBACK_RETRY_SECONDS.
 */
export async function withRetry(
  request,
  { sleep, retryAfter = () => undefined, maxRetries = MAX_RETRIES } = {},
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await request();
    } catch (error) {
      const status = statusOf(error);
      if (status === 429 && attempt < maxRetries) {
        await sleep(retryAfterSeconds(retryAfter(error)));
        continue;
      }
      if (status && messages[status]) throw new Error(messages[status]);
      if (status) throw new Error(`The Ansvisor API answered ${status}. Try again later.`);
      throw error;
    }
  }
}

/**
 * Waits without timers: the handler sandbox has no setTimeout. Atomics.wait
 * blocks the sandbox's thread without using the CPU; where it isn't allowed,
 * it falls back to checking the clock.
 */
export function blockingSleep(seconds) {
  const ms = Math.max(0, seconds) * 1000;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
    return;
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      // busy wait: only reached on a 429, at most MAX_RETRIES times
    }
  }
}
