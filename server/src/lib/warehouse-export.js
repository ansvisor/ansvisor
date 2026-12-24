/**
 * Warehouse exports (00645, scale plan PR 18, Enterprise): each brand's day
 * as files in the workspace's own S3 or GCS bucket, every morning. This
 * module holds what the worker (warehouse-export-worker.js), the internal
 * routes and the tests need, and nothing that reads the database.
 *
 * Decisions (owner, 2026-12-17):
 *   - NDJSON gzip by default, CSV gzip on request (lists joined with "|").
 *   - Every AI answer of the day, its full text included, plus a small
 *     summary per platform.
 *   - One file per brand per day, written after the day's last run.
 *   - On connect, the last 30 days once (when the box is ticked); a day that
 *     fails is written again on a later run, up to 7 days back.
 *
 * Days are UTC days, as Visibility, the answers API and the answer export
 * count them; a run never splits its answers over two UTC days
 * (daily-runs.js QUIET_UTC_HOURS).
 */

import { csvRowLines, toCsv } from './csv.js';
import { runHoursToday } from './daily-runs.js';

/** The days written once on connect, when the box is ticked. */
export const BACKFILL_DAYS = 30;
/** How far back a failed or missing day is written again. */
export const CATCH_UP_DAYS = 7;
/** The panel's list of files. */
export const LIST_DAYS = 30;
/** A failing connection is tried again this often (or at once with "Try again now"). */
export const RETRY_FAILING_MS = 60 * 60_000;
/**
 * Extra runs a day (00638) leave no stamp: their answers are waited for this
 * long after the day's last run hour.
 */
export const EXTRA_RUN_WAIT_MS = 2 * 60 * 60_000;
/** A day with no finished run is written (or marked empty) this long after it ends. */
export const DAY_OVER_WAIT_MS = 3 * 60 * 60_000;
/** A day taken by a server that went quiet this long is taken again. */
export const STALE_CLAIM_MS = 30 * 60_000;
/** Files written per connection in one pass; the next pass goes on (a backfill trickles). */
export const FILES_PER_PASS = 24;
/** Answers read per request. */
export const PAGE_ROWS = 500;

const DAY_MS = 86_400_000;

/** The External ID a workspace's S3 role must require: ours, one per workspace, never the customer's. */
export const externalIdOf = (organizationId) => `ansvisor-${organizationId}`;

/**
 * Google Cloud Storage has no External ID: every workspace grants the same
 * service account. So on GCS each workspace writes only under its own
 * folder, `{folder}/ansvisor-{workspace id}/`, and the customer's grant is
 * limited to that folder with an IAM condition (the dialog gives it to
 * copy). Only the bucket's owner can add that condition, so it proves the
 * bucket is the workspace's. Before writing, a file is tried in another
 * workspace's folder (ownershipProbeKey): a bucket that takes it isn't
 * limited to this workspace, and nothing is written there.
 */
export const workspaceFolderOf = (organizationId) => externalIdOf(organizationId);

/** No workspace has this id: the folder the ownership check tries. */
export const PROBE_WORKSPACE_ID = '00000000-0000-0000-0000-000000000000';

const joinPath = (...parts) => parts.filter(Boolean).join('/');

/** The ownership check's file: in another workspace's folder, one name, so at most one is ever left. */
export const ownershipProbeKey = (prefix) =>
  joinPath(
    cleanPrefix(prefix),
    workspaceFolderOf(PROBE_WORKSPACE_ID),
    '_ansvisor_ownership_check.json',
  );

/**
 * Where a connection writes, as the writers need it: on S3 the folder as
 * typed with the workspace's External ID; on GCS the workspace's folder
 * under it, and the folder as typed for the ownership check.
 *
 * @param {{ provider: string, bucket: string, prefix?: string, region?: string, roleArn?: string }} conn
 * @param {string} organizationId
 */
export function writeConnection(conn, organizationId) {
  const prefix = cleanPrefix(conn.prefix);
  if (conn.provider === 'gcs') {
    return {
      provider: 'gcs',
      bucket: conn.bucket,
      prefix: joinPath(prefix, workspaceFolderOf(organizationId)),
      basePrefix: prefix,
    };
  }
  return { ...conn, prefix, externalId: externalIdOf(organizationId) };
}

/** The answer columns read from prompt_results. */
export const RESULT_COLUMNS =
  'id, created_at, prompt_id, platform, model_used, region, response, citations, mention_count, mention_position, mentioned_entity_count, citation_count, citation_position, competitor_mentions, visibility_score, sentiment, search_queries, follow_up_questions';

/** YYYY-MM-DD of an instant (UTC). */
export const dayOf = (at) => new Date(at).toISOString().slice(0, 10);

/** The day `n` days before `day`. */
export const daysBefore = (day, n) => dayOf(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS);

/** A day's bounds, for created_at >= start and < end. */
export function dayBounds(day) {
  const start = Date.parse(`${day}T00:00:00Z`);
  return { start: new Date(start).toISOString(), end: new Date(start + DAY_MS).toISOString() };
}

/** The folder as stored: no slashes at the ends, none doubled. */
export const cleanPrefix = (prefix) =>
  String(prefix ?? '')
    .trim()
    .split('/')
    .filter(Boolean)
    .join('/');

/** A Google Cloud project id: 6–30 lower-case letters, digits and dashes (00690). */
export const BQ_PROJECT = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/** A BigQuery dataset id: letters, digits and underscores (00690). */
export const BQ_DATASET = /^[A-Za-z0-9_]{1,1024}$/;

const BUCKET = /^[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-[0-9]$/;
const ROLE_ARN = /^arn:aws[a-z-]*:iam::[0-9]{12}:role\/[A-Za-z0-9+=,.@_/-]{1,512}$/;
// A folder: letters, digits and - _ . = / only, so a key needs no care.
const PREFIX = /^[A-Za-z0-9._=/-]{0,200}$/;

/**
 * A connection as typed, checked and cleaned (00645's own checks, and a
 * folder a warehouse reads without care). The External ID is never the
 * caller's: it is the workspace's own.
 *
 * @returns {{ ok: true, value: object } | { ok: false, error: string }}
 */
export function checkConnection(raw) {
  const provider = raw?.provider;
  if (provider === 'bigquery') {
    const project = String(raw?.project ?? '').trim();
    if (!BQ_PROJECT.test(project)) return { ok: false, error: 'project' };
    const dataset = String(raw?.dataset ?? '').trim();
    if (!BQ_DATASET.test(dataset)) return { ok: false, error: 'dataset' };
    return { ok: true, value: { provider, project, dataset } };
  }
  if (provider !== 's3' && provider !== 'gcs') return { ok: false, error: 'provider' };
  const bucket = String(raw?.bucket ?? '').trim();
  if (!BUCKET.test(bucket) || bucket.includes('..')) return { ok: false, error: 'bucket' };
  const prefix = cleanPrefix(raw?.prefix);
  if (!PREFIX.test(prefix) || prefix.split('/').some((s) => s === '.' || s === '..')) {
    return { ok: false, error: 'prefix' };
  }
  if (provider === 'gcs') return { ok: true, value: { provider, bucket, prefix } };
  const region = String(raw?.region ?? '').trim();
  if (!REGION.test(region)) return { ok: false, error: 'region' };
  const roleArn = String(raw?.roleArn ?? '').trim();
  if (!ROLE_ARN.test(roleArn)) return { ok: false, error: 'role_arn' };
  return { ok: true, value: { provider, bucket, prefix, region, roleArn } };
}

const slugOf = (brand) =>
  String(brand?.slug || brand?.id || 'brand')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'brand';

const extOf = (format) => (format === 'csv' ? 'csv' : 'ndjson');

/**
 * Where a brand's day goes: folders by kind, date and brand, so a warehouse
 * reads one day or one brand at a time (Hive-style partitions).
 * `{prefix}/answers/date=2026-12-17/brand=acme-outdoor.ndjson.gz`
 *
 * @param {'answers' | 'summary'} kind
 */
export function objectKey({ prefix, kind, day, brand, format }) {
  const path = `${kind}/date=${day}/brand=${slugOf(brand)}.${extOf(format)}.gz`;
  return prefix ? `${prefix}/${path}` : path;
}

/**
 * The test file's key. A new name each time: a GCS Storage Object Creator
 * may add a file but not replace one.
 */
export function testKey(prefix, now = new Date()) {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const name = `_ansvisor_test/${stamp}.json`;
  return prefix ? `${prefix}/${name}` : name;
}

/** The test file's content: no names, nothing of the workspace's data. */
export const testFileBody = (now = new Date()) =>
  `${JSON.stringify({ ansvisor: 'test', written_at: now.toISOString() })}\n`;

/** The bucket's address as the panel shows it: s3://bucket/folder/ */
export function bucketUrl({ provider, bucket, prefix }) {
  const scheme = provider === 'gcs' ? 'gs' : 's3';
  return `${scheme}://${bucket}/${prefix ? `${prefix}/` : ''}`;
}

const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
/** The sentiments an analysis gives (00688). */
const SENTIMENTS = ['positive', 'neutral', 'negative'];

/**
 * A competitor_mentions entry's sentiment and reason as the files give them:
 * null when it wasn't analysed or the brand's sentiment analysis is off.
 */
export function competitorSentiment(entry, sentimentOn = true) {
  const read = sentimentOn && SENTIMENTS.includes(entry?.sentiment);
  return {
    sentiment: read ? entry.sentiment : null,
    sentiment_reason:
      read && typeof entry.sentiment_reason === 'string' ? entry.sentiment_reason : null,
  };
}

const positionOf = (value) => {
  const n = Number(value);
  return value === null || value === undefined || !Number.isFinite(n) || n <= 0 ? null : n;
};

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * The searches an engine ran to build an answer (prompt_results.search_queries,
 * 00021): each once, in the order the engine ran them, with the engine's own
 * label where it gives one (Perplexity) and the engine that ran it.
 *
 * @param {unknown} stored
 * @returns {{ query: string, engine: string | null, source_platform: string | null }[]}
 */
export function fanOutsOf(stored) {
  if (!Array.isArray(stored)) return [];
  const seen = new Set();
  const out = [];
  for (const item of stored) {
    const query = typeof item?.query === 'string' ? oneLine(item.query) : '';
    const key = query.toLowerCase();
    if (!query || seen.has(key)) continue;
    seen.add(key);
    out.push({
      query,
      engine: typeof item.engine === 'string' && item.engine ? item.engine : null,
      source_platform:
        typeof item.source_platform === 'string' && item.source_platform
          ? item.source_platform
          : null,
    });
  }
  return out;
}

/**
 * The follow-up questions ChatGPT suggested after an answer
 * (prompt_results.follow_up_questions, 00652): each once, in its order.
 *
 * @param {unknown} stored
 * @returns {string[]}
 */
export function followUpsOf(stored) {
  if (!Array.isArray(stored)) return [];
  const seen = new Set();
  const out = [];
  for (const text of stored) {
    const question = typeof text === 'string' ? oneLine(text) : '';
    const key = question.toLowerCase();
    if (!question || seen.has(key)) continue;
    seen.add(key);
    out.push(question);
  }
  return out;
}

/**
 * Which of its UTC day's answers to the same prompt, engine, model and
 * location an answer is (1 for the first), as the answers API's `run`. Call
 * it for every answer of a day, oldest first.
 */
export function dayRunCounter() {
  const seen = new Map();
  return (row) => {
    const key = `${row.prompt_id}|${row.platform}|${row.model_used ?? ''}|${row.region ?? ''}`;
    const run = (seen.get(key) ?? 0) + 1;
    seen.set(key, run);
    return run;
  };
}

/**
 * One answer as the files give it: the answers API's shape (GET
 * /api/v1/answers), with its day and brand, so a warehouse joins files
 * without reading their folders.
 *
 * @param {Record<string, any>} row a prompt_results row (RESULT_COLUMNS)
 * @param {{ id: string, name: string }} brand
 * @param {{ text: string, topic: string } | undefined} prompt
 * @param {number} run dayRunCounter's
 * @param {boolean} sentimentOn the brand's sentiment analysis is on
 */
export function answerRecord(row, brand, prompt, run, sentimentOn = true) {
  const citations = Array.isArray(row.citations) ? row.citations : [];
  const competitors = Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [];
  const mentionCount = count(row.mention_count);
  return {
    id: row.id,
    day: dayOf(row.created_at),
    created_at: row.created_at,
    brand_id: brand.id,
    brand: brand.name ?? '',
    prompt_id: row.prompt_id,
    prompt: prompt?.text ?? '',
    topic: prompt?.topic ?? '',
    platform: row.platform,
    model: row.model_used ?? null,
    region: row.region ?? null,
    run,
    mentioned: mentionCount > 0,
    mention_count: mentionCount,
    position: positionOf(row.mention_position),
    brands_named: row.mentioned_entity_count == null ? null : count(row.mentioned_entity_count),
    citation_count: count(row.citation_count),
    // Where the brand's site ranks among the answer's sources (#3646); null when not cited.
    citation_position: positionOf(row.citation_position),
    visibility_score: count(row.visibility_score),
    sentiment: sentimentOn ? (row.sentiment ?? null) : null,
    competitors: competitors
      .filter((c) => c && typeof c.name === 'string')
      .map((c) => ({
        competitor_id: typeof c.competitor_id === 'string' ? c.competitor_id : null,
        name: c.name,
        mention_count: count(c.mention_count),
        citation_count: count(c.citation_count),
        position: positionOf(c.mention_position),
        // How the answer treats it (00688); null when not analysed.
        ...competitorSentiment(c, sentimentOn),
      })),
    citations: citations
      .filter((c) => c && typeof c.url === 'string')
      .map((c, i) => ({
        position: i + 1,
        url: c.url,
        title: typeof c.title === 'string' ? c.title : null,
      })),
    response: row.response ?? '',
    // The searches the engine ran for this answer; empty where it shows none.
    fan_outs: fanOutsOf(row.search_queries),
    // ChatGPT's suggested next questions; empty for other platforms.
    follow_up_questions: followUpsOf(row.follow_up_questions),
  };
}

/** The answers CSV's columns, in order; new ones only ever go at the end. */
export const ANSWER_CSV_HEADERS = [
  'id',
  'day',
  'created_at',
  'brand_id',
  'brand',
  'prompt_id',
  'prompt',
  'topic',
  'platform',
  'model',
  'region',
  'run',
  'mentioned',
  'mention_count',
  'position',
  'brands_named',
  'citation_count',
  'visibility_score',
  'sentiment',
  'competitors',
  'competitor_positions',
  'citation_urls',
  'response',
  'citation_position',
  'fan_out_queries',
  'follow_up_questions',
  'competitor_sentiments',
];

/** The CSV's list separator (owner, 2026-12-17). */
export const LIST_SEPARATOR = '|';

const csvAnswer = (r) => ({
  ...r,
  mentioned: r.mentioned ? 'true' : 'false',
  competitors: r.competitors.map((c) => c.name).join(LIST_SEPARATOR),
  competitor_positions: r.competitors.map((c) => c.position ?? '').join(LIST_SEPARATOR),
  competitor_sentiments: r.competitors.map((c) => c.sentiment ?? '').join(LIST_SEPARATOR),
  citation_urls: r.citations.map((c) => c.url).join(LIST_SEPARATOR),
  fan_out_queries: r.fan_outs.map((f) => f.query).join(LIST_SEPARATOR),
  follow_up_questions: r.follow_up_questions.join(LIST_SEPARATOR),
});

/** The summary's columns, in order. */
export const SUMMARY_CSV_HEADERS = [
  'day',
  'brand_id',
  'brand',
  'platform',
  'answers',
  'prompts',
  'mention_rate',
  'citation_rate',
  'share_of_voice',
  'avg_position',
  'avg_visibility_score',
  'positive',
  'neutral',
  'negative',
  'avg_citation_position',
];

/** A file's header line (CSV), or nothing (NDJSON). */
export const headerText = (kind, format) =>
  format === 'csv'
    ? `${toCsv([], kind === 'summary' ? SUMMARY_CSV_HEADERS : ANSWER_CSV_HEADERS)}\n`
    : '';

/** Records as a file's lines: NDJSON, or CSV rows without the header. */
export function formatLines(kind, records, format) {
  if (records.length === 0) return '';
  if (format !== 'csv') return records.map((r) => `${JSON.stringify(r)}\n`).join('');
  return kind === 'summary'
    ? csvRowLines(records, SUMMARY_CSV_HEADERS)
    : csvRowLines(records.map(csvAnswer), ANSWER_CSV_HEADERS);
}

const round1 = (n) => Math.round(n * 10) / 10;
const pct = (part, whole) => (whole > 0 ? round1((part / whole) * 100) : 0);

/**
 * The day's summary, adding answers one by one: per platform and for all
 * of them ('all'). Rates are percentages of the answers; share of voice is
 * the brand's mentions among its and its competitors'.
 */
export function summaryCounter(brand, day) {
  const groups = new Map();
  const groupOf = (platform) => {
    if (!groups.has(platform)) {
      groups.set(platform, {
        answers: 0,
        prompts: new Set(),
        mentioned: 0,
        cited: 0,
        brandMentions: 0,
        allMentions: 0,
        positions: 0,
        positionSum: 0,
        citedPositions: 0,
        citedPositionSum: 0,
        scoreSum: 0,
        positive: 0,
        neutral: 0,
        negative: 0,
      });
    }
    return groups.get(platform);
  };
  return {
    add(record) {
      for (const g of [groupOf(record.platform), groupOf('all')]) {
        g.answers += 1;
        g.prompts.add(record.prompt_id);
        if (record.mentioned) g.mentioned += 1;
        if (record.citation_count > 0) g.cited += 1;
        g.brandMentions += record.mention_count;
        g.allMentions +=
          record.mention_count + record.competitors.reduce((s, c) => s + c.mention_count, 0);
        if (record.position != null) {
          g.positions += 1;
          g.positionSum += record.position;
        }
        if (record.citation_position != null) {
          g.citedPositions += 1;
          g.citedPositionSum += record.citation_position;
        }
        g.scoreSum += record.visibility_score;
        if (record.sentiment === 'positive') g.positive += 1;
        else if (record.sentiment === 'negative') g.negative += 1;
        else if (record.sentiment === 'neutral') g.neutral += 1;
      }
    },
    rows() {
      return [...groups]
        .sort(([a], [b]) => (a === 'all' ? 1 : b === 'all' ? -1 : a < b ? -1 : 1))
        .map(([platform, g]) => ({
          day,
          brand_id: brand.id,
          brand: brand.name ?? '',
          platform,
          answers: g.answers,
          prompts: g.prompts.size,
          mention_rate: pct(g.mentioned, g.answers),
          citation_rate: pct(g.cited, g.answers),
          share_of_voice: pct(g.brandMentions, g.allMentions),
          avg_position: g.positions > 0 ? round1(g.positionSum / g.positions) : null,
          avg_visibility_score: g.answers > 0 ? round1(g.scoreSum / g.answers) : 0,
          positive: g.positive,
          neutral: g.neutral,
          negative: g.negative,
          avg_citation_position:
            g.citedPositions > 0 ? round1(g.citedPositionSum / g.citedPositions) : null,
        }));
    },
  };
}

/**
 * Whether a brand's day can be written: after the day's last run.
 *
 *   - Never before the day's first run hour has a finished full run (a
 *     "Track now" earlier that night doesn't count), nor while a full run of
 *     the day is still open.
 *   - A brand with extra runs a day (00638) waits EXTRA_RUN_WAIT_MS past its
 *     last run hour: those runs leave no stamp.
 *   - A day no finished run reached (a missed run, a paused brand) is
 *     written anyway DAY_OVER_WAIT_MS after it ends: with what it has, or
 *     as empty.
 *
 * @param {{
 *   day: string, now: Date, zone: string | null, maxRuns: number,
 *   runs: { started_at: string, completed_at: string | null }[],
 * }} input runs: the brand's full runs started that day
 */
export function dayIsReady({ day, now, zone, maxRuns, runs }) {
  const start = Date.parse(`${day}T00:00:00Z`);
  const at = now.getTime();
  if (at >= start + DAY_MS + DAY_OVER_WAIT_MS) return true;
  const hours = runHoursToday(maxRuns, zone, new Date(start)).map((d) => d.getTime());
  if (hours.length === 0) return false;
  const first = hours[0];
  const last = hours[hours.length - 1];
  if (runs.some((r) => !r.completed_at)) return false;
  const finished = runs.some((r) => r.completed_at && Date.parse(r.started_at) >= first);
  if (!finished) return false;
  return maxRuns > 1 ? at >= last + EXTRA_RUN_WAIT_MS : true;
}

/**
 * What the sweep does with a brand's day: 'write' it, or nothing.
 *
 *   - queued (a person asked): written now, whatever its day.
 *   - none yet: written once ready, if it is within CATCH_UP_DAYS, or
 *     before the connect day (the history the box asked for); a day the
 *     connection was paused through beyond that is left alone.
 *   - failed: written again within CATCH_UP_DAYS.
 *   - writing: taken again once its server went quiet.
 *   - written, empty: done.
 *
 * @param {{
 *   day: string, today: string, startDay: string, connectDay: string,
 *   row?: { status: string, claimed_at?: string | null } | null,
 *   ready: boolean, now: Date,
 * }} input
 * @returns {'write' | null}
 */
export function dayAction({ day, today, startDay, connectDay, row, ready, now }) {
  if (row?.status === 'queued') return 'write';
  if (day < startDay || day > today) return null;
  if (row?.status === 'written' || row?.status === 'empty') return null;
  if (row?.status === 'writing') {
    const claimed = row.claimed_at ? Date.parse(row.claimed_at) : 0;
    return now.getTime() - claimed >= STALE_CLAIM_MS && ready ? 'write' : null;
  }
  const recent = day >= daysBefore(today, CATCH_UP_DAYS);
  if (row?.status === 'failed') return recent && ready ? 'write' : null;
  // No row yet.
  if (!ready) return null;
  return recent || day < connectDay ? 'write' : null;
}

/**
 * The days the sweep looks at, newest first: from the first day sent, at
 * most LIST_DAYS back, to today.
 */
export function sweepDays(startDay, today) {
  const first = startDay > daysBefore(today, LIST_DAYS) ? startDay : daysBefore(today, LIST_DAYS);
  const days = [];
  for (let d = today; d >= first; d = daysBefore(d, 1)) days.push(d);
  return days;
}

/**
 * The failures the panel explains, by code. A connection-wide one (access,
 * the bucket, our own setup) stops the connection's pass and marks it
 * failed; the others stay on their day.
 */
export const ERROR_CODES = [
  'not_configured',
  'server_credentials',
  'role_denied',
  'write_denied',
  'bucket_not_found',
  'wrong_region',
  'already_exists',
  'unreachable',
  'write_failed',
  'read_failed',
  'bucket_not_verified',
  // BigQuery (00690): the dataset isn't there or its label isn't this
  // workspace's; a load job refused the day's rows.
  'dataset_not_found',
  'dataset_not_verified',
  'load_failed',
];

const CONNECTION_ERRORS = new Set([
  'bucket_not_verified',
  'dataset_not_found',
  'dataset_not_verified',
  'not_configured',
  'server_credentials',
  'role_denied',
  'write_denied',
  'bucket_not_found',
  'wrong_region',
  'unreachable',
]);

/** A failure's code as kept (ERROR_CODES), from whatever was thrown. */
export const errorCodeOf = (err) => (ERROR_CODES.includes(err?.code) ? err.code : 'write_failed');

/** Whether a failure is the connection's, not the day's. */
export const isConnectionError = (code) => CONNECTION_ERRORS.has(code);
