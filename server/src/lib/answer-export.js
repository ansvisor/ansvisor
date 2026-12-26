import { createHmac, timingSafeEqual } from 'node:crypto';
import { csvRowLines, toCsv } from './csv.js';
import { competitorSentiment } from './warehouse-export.js';

/**
 * Answer exports (00633, scale plan PR 9): every AI answer of a brand in a
 * range of days, with its full text, as one gzipped CSV or NDJSON file. The
 * worker (answer-export-worker.js) writes it day by day as gzip parts; the
 * download route streams the parts in name order as one file. This module
 * holds what both need and nothing that reads the database.
 */

/** The private bucket the parts are kept in (00633). */
export const EXPORT_BUCKET = 'answer-exports';

/** How long a ready file is kept, and its link works (owner, 2026-12-15: 7 days). */
export const EXPORT_KEEP_DAYS = 7;

/** Rows read per request, and the most rows in one part (a part stays far below the storage's limit). */
export const EXPORT_PAGE_ROWS = 500;
export const EXPORT_PART_ROWS = 10_000;

/** How long a download link the app signs stays good. */
export const DOWNLOAD_LINK_SECONDS = 10 * 60;

/** The columns of the CSV, in order: Visibility's quick CSV's, and the answer last. */
export const CSV_HEADERS = [
  'created_at',
  'prompt',
  'topic',
  'platform',
  'model',
  'region',
  'run',
  'mention_count',
  'citation_count',
  'visibility_score',
  'sentiment',
  'citation_urls',
  'competitor_mentions',
  'response',
  'citation_position',
  'competitor_sentiments',
];

/** The answer's columns read from prompt_results, page by page. */
export const RESULT_COLUMNS =
  'id, created_at, prompt_id, platform, model_used, region, mention_count, citation_count, citation_position, visibility_score, sentiment, response, citations, competitor_mentions';

/** Each UTC day from `from` to `to`, both included, as YYYY-MM-DD. */
export function exportDays(from, to) {
  const days = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** A day's bounds, for created_at >= start and < end. */
export function dayBounds(day) {
  const start = new Date(`${day}T00:00:00Z`);
  const end = new Date(start.getTime() + 86_400_000);
  return { start: start.toISOString(), end: end.toISOString() };
}

/** The folder of an export's parts. */
export const exportFolder = (job) => `${job.organization_id}/${job.id}`;

/** The CSV header's own part: first in name order, before every `d…` day part. */
export const HEADER_PART = '0000-header.gz';

/** A day's nth part (0-based): `d2026-12-01-000.gz`. */
export const dayPartName = (day, index) => `d${day}-${String(index).padStart(3, '0')}.gz`;

/** The parts of one day, by name, to clear a day written halfway before writing it again. */
export const isDayPart = (name, day) => name.startsWith(`d${day}-`);

/** The parts that make the file, in the order they are joined. */
export function partsInOrder(names) {
  return names.filter((n) => n === HEADER_PART || /^d\d{4}-\d{2}-\d{2}-\d{3}\.gz$/.test(n)).sort();
}

/**
 * Which of its UTC day's answers to the same prompt, engine, model and
 * location an answer is (1 for the first), as Visibility tells a day's runs
 * apart (prompt_results_superseded). Call it for every answer of a day, oldest
 * first (created_at, id): it counts them.
 *
 * @returns {(row: Record<string, any>) => number}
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
 * One answer as the export gives it.
 * @param {Record<string, any>} row a prompt_results row (RESULT_COLUMNS)
 * @param {{ text: string, topic: string } | undefined} prompt
 * @param {number} [run] which of the day's answers it is (dayRunCounter), 1 by default
 */
export function exportRecord(row, prompt, run = 1) {
  const citations = Array.isArray(row.citations) ? row.citations : [];
  const competitors = Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [];
  return {
    id: row.id,
    created_at: row.created_at,
    prompt_id: row.prompt_id,
    prompt: prompt?.text ?? '',
    topic: prompt?.topic ?? '',
    platform: row.platform,
    model: row.model_used ?? '',
    region: row.region ?? '',
    run,
    mention_count: row.mention_count ?? 0,
    citation_count: row.citation_count ?? 0,
    // Where the brand's site ranks among the answer's sources (#3646); empty when not cited.
    citation_position: row.citation_position ?? null,
    visibility_score: row.visibility_score ?? 0,
    sentiment: row.sentiment ?? '',
    response: row.response ?? '',
    citations: citations
      .filter((c) => c && typeof c.url === 'string')
      .map((c) => ({ url: c.url, title: typeof c.title === 'string' ? c.title : null })),
    competitor_mentions: competitors
      .filter((c) => c && typeof c.name === 'string')
      .map((c) => ({
        name: c.name,
        mention_count: Number(c.mention_count) || 0,
        // How the answer treats it (00688); null when not analysed.
        sentiment: competitorSentiment(c).sentiment,
      })),
  };
}

/** Records as the file's text: CSV lines (no header) or NDJSON lines. */
export function formatRecords(records, format) {
  if (format === 'ndjson') return records.map((r) => `${JSON.stringify(r)}\n`).join('');
  return csvRowLines(
    records.map((r) => ({
      ...r,
      citation_urls: r.citations.map((c) => c.url).join(', '),
      competitor_mentions: r.competitor_mentions
        .map((c) => `${c.name}:${c.mention_count}`)
        .join(', '),
      competitor_sentiments: r.competitor_mentions
        .filter((c) => c.sentiment)
        .map((c) => `${c.name}:${c.sentiment}`)
        .join(', '),
    })),
    CSV_HEADERS,
  );
}

/** The CSV's header line. */
export const csvHeaderLine = () => `${toCsv([], CSV_HEADERS)}\n`;

/**
 * How the download is laid out (00633 layout): one gzip file of every day,
 * or a .zip of one file per day (a spreadsheet takes 1,048,576 rows; a large
 * brand's month is more), each a whole CSV with its header, or NDJSON.
 */
export const EXPORT_LAYOUTS = ['single', 'daily'];

const slugOf = (brandSlug) => String(brandSlug || 'brand').replace(/[^a-z0-9-]+/gi, '-') || 'brand';
const extOf = (job) => (job.format === 'ndjson' ? 'ndjson' : 'csv');

/** What the file is called when it is downloaded. */
export function exportFileName(job, brandSlug) {
  const name = `${slugOf(brandSlug)}_answers_${job.day_from}_${job.day_to}`;
  return job.layout === 'daily' ? `${name}.zip` : `${name}.${extOf(job)}.gz`;
}

/** A day's file in the .zip: `acme_answers_2026-12-01.csv`. */
export const dayFileName = (job, brandSlug, day) =>
  `${slugOf(brandSlug)}_answers_${day}.${extOf(job)}`;

/** The day parts by day, in order: [[day, [part, …]], …]. Days with no answers have none. */
export function partsByDay(names) {
  const days = new Map();
  for (const name of partsInOrder(names)) {
    const day = /^d(\d{4}-\d{2}-\d{2})-\d{3}\.gz$/.exec(name)?.[1];
    if (!day) continue;
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(name);
  }
  return [...days];
}

/**
 * The filters an export keeps (00633 filters): only these keys, each a short
 * text. Anything else is dropped.
 */
export function cleanFilters(raw) {
  const out = {};
  const value = (v) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null);
  for (const key of ['model', 'region', 'topicId', 'stage']) {
    const v = value(raw?.[key]);
    if (v) out[key] = v;
  }
  return out;
}

/** The download link's signature: the app signs it, this server checks it (CRON_SECRET). */
export function signDownload(id, expires, secret) {
  return createHmac('sha256', secret).update(`answer-export:${id}:${expires}`).digest('hex');
}

/** True when the link is the app's and still good. */
export function verifyDownload(id, expires, signature, secret, now = Date.now()) {
  if (!secret || typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const exp = Number(expires);
  if (
    !Number.isInteger(exp) ||
    exp * 1000 < now ||
    exp * 1000 > now + 2 * DOWNLOAD_LINK_SECONDS * 1000
  ) {
    return false;
  }
  const want = Buffer.from(signDownload(id, exp, secret), 'hex');
  const got = Buffer.from(signature, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}
