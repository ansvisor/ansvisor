import { createHmac, timingSafeEqual } from 'node:crypto';
import { csvRowLines, toCsv } from './csv.js';
import { CSV_HEADERS as ANSWER_CSV_HEADERS } from './answer-export.js';

/**
 * Account exports (00642, scale plan PR 20): all of a workspace's data, or
 * some brands', as one .zip, for a contract that ends or a GDPR / KVKK data
 * request. The worker (account-export-worker.js) writes the package's files
 * ("sections") one after the other as gzip parts; the download route zips
 * them as it streams, with a README first. This module holds what both need
 * and nothing that reads the database.
 *
 * What goes in is listed column by column: a column not named here never
 * leaves (secrets, tokens, billing ids, internal costs, providers' raw data).
 */

/** The parts are kept in the answer exports' private bucket (00633), in a folder of their own. */
export const EXPORT_BUCKET = 'answer-exports';

/** How long a ready package is kept (owner, 2026-12-17: 7 days, as the answer export). */
export const EXPORT_KEEP_DAYS = 7;

/** Rows read per request, and the most rows in one part. */
export const EXPORT_PAGE_ROWS = 500;
export const EXPORT_PART_ROWS = 10_000;

/**
 * Parts in one file of the .zip: 200,000 rows at most, so a month of a very
 * large brand's answers is a few files, each far below the zip's 4 GiB entry
 * limit (lib/zip-stream.js has no Zip64) and each opening in a spreadsheet.
 */
export const ENTRY_PARTS = 20;

/**
 * The package's most bytes, its parts' compressed size (owner, 2026-12-17:
 * 4 GB). The zip holds about as much, below its 4 GiB limit.
 */
export const EXPORT_MAX_BYTES = 3.75 * 1024 ** 3;

/** The most sections a package has: the zip takes 65,535 files with the README and the splits. */
export const EXPORT_MAX_SECTIONS = 20_000;

/** How long a download link the app signs stays good. */
export const DOWNLOAD_LINK_SECONDS = 10 * 60;

/** The folder of an export's parts. */
export const exportFolder = (job) => `${job.organization_id}/account/${job.id}`;

/** The package's plan (brands and sections), kept beside its parts. */
export const MANIFEST_PART = 'manifest.json.gz';

/** Section n's part p: `s0003-0000.gz`. */
export const partName = (section, part) =>
  `s${String(section).padStart(4, '0')}-${String(part).padStart(4, '0')}.gz`;

/** A section's parts, by name. */
export const isSectionPart = (name, section) =>
  name.startsWith(`s${String(section).padStart(4, '0')}-`);

/** The parts by section, in order: Map(section → [part, …]). */
export function partsBySection(names) {
  const sections = new Map();
  for (const name of [...names].sort()) {
    const m = /^s(\d{4})-\d{4}\.gz$/.exec(name);
    if (!m) continue;
    const n = Number(m[1]);
    if (!sections.has(n)) sections.set(n, []);
    sections.get(n).push(name);
  }
  return sections;
}

/** The answers' CSV columns: the answer export's, with the ids that join the other files. */
export const ANSWER_HEADERS = ['id', 'prompt_id', ...ANSWER_CSV_HEADERS];

/**
 * The files every brand has, in order. `table` sections read the brand's
 * rows of a table, `columns` and nothing else, oldest id first (or `order`,
 * a table with no id). The others are read their own way (the worker).
 */
const BRAND_TABLES = [
  {
    file: 'domains.csv',
    table: 'brand_domains',
    columns: ['id', 'domain', 'country', 'is_primary', 'created_at'],
  },
  {
    file: 'platforms.csv',
    table: 'brand_platforms',
    columns: [
      'id',
      'platform',
      'is_enabled',
      'api_model',
      'check_frequency',
      'last_checked_at',
      'created_at',
    ],
  },
  { file: 'topics.csv', table: 'topics', columns: ['id', 'name', 'is_active', 'created_at'] },
  {
    kind: 'prompts',
    file: 'prompts.csv',
    columns: [
      'id',
      'text',
      'topic_id',
      'topic',
      'category',
      'platforms',
      'regions',
      'models',
      'is_active',
      'created_at',
    ],
  },
  {
    kind: 'promptChild',
    file: 'prompt_notes.csv',
    table: 'prompt_notes',
    columns: ['id', 'prompt_id', 'body', 'author_id', 'created_at'],
  },
  {
    kind: 'promptChild',
    file: 'prompt_target_urls.csv',
    table: 'prompt_target_urls',
    columns: ['id', 'prompt_id', 'url', 'label', 'added_by', 'created_at'],
  },
  {
    file: 'competitors.csv',
    table: 'competitors',
    columns: ['id', 'name', 'domain', 'created_at'],
  },
  {
    file: 'trend_notes.csv',
    table: 'brand_notes',
    columns: ['id', 'day', 'title', 'body', 'created_by', 'created_at', 'updated_at'],
  },
  {
    file: 'influencers.csv',
    table: 'brand_creators',
    columns: [
      'creator_key',
      'channel',
      'label',
      'url',
      'followed',
      'stage',
      'live_on',
      'note',
      'joined_to',
      'created_at',
      'updated_at',
    ],
    order: ['creator_key'],
  },
  { kind: 'answers' },
  {
    file: 'sentiment_overrides.csv',
    table: 'sentiment_overrides',
    columns: [
      'id',
      'result_id',
      'previous_sentiment',
      'sentiment',
      'note',
      'user_name',
      'created_at',
    ],
  },
  {
    file: 'daily_visibility.csv',
    table: 'insights_brand_daily',
    columns: [
      'day',
      'platform',
      'model_used',
      'region',
      'answer_count',
      'mention_answers',
      'citation_answers',
      'sum_visibility',
      'total_mentions',
      'total_citations',
      'positive_count',
    ],
    order: ['day', 'platform', 'model_used', 'region'],
  },
  {
    file: 'action_center.ndjson',
    table: 'actions',
    columns: [
      'id',
      'action_no',
      'category',
      'kind',
      'impact',
      'status',
      'payload',
      'kpi_keys',
      'baseline',
      'assignee_id',
      'due_date',
      'created_at',
      'updated_at',
      'completed_at',
    ],
  },
  {
    kind: 'actionTasks',
    file: 'action_center_steps.csv',
    columns: ['id', 'action_id', 'position', 'task_key', 'status', 'created_at', 'updated_at'],
  },
  {
    file: 'content_drafts.ndjson',
    table: 'content_drafts',
    columns: [
      'id',
      'title',
      'page_type',
      'method',
      'status',
      'author',
      'created_by',
      'score_before',
      'score_after',
      'created_at',
      'updated_at',
      'body_html',
    ],
  },
  {
    file: 'content_opportunities.ndjson',
    table: 'content_opportunities',
    columns: [
      'id',
      'prompt_id',
      'title',
      'description',
      'type',
      'impact',
      'opportunity_score',
      'status',
      'brief',
      'created_at',
      'updated_at',
    ],
  },
  {
    file: 'page_opportunities.csv',
    table: 'page_opportunities',
    columns: [
      'id',
      'landing_page',
      'kind',
      'value_signal',
      'sessions',
      'engaged_sessions',
      'key_events',
      'transactions',
      'revenue',
      'ai_sessions',
      'ai_platforms',
      'window_days',
      'first_detected_at',
      'last_detected_at',
      'resolved_at',
    ],
  },
  {
    file: 'site_audits.ndjson',
    table: 'site_audits',
    columns: [
      'id',
      'url',
      'final_url',
      'status',
      'total_score',
      'category_scores',
      'signals_evaluated',
      'signals_total',
      'created_at',
      'completed_at',
    ],
  },
  {
    file: 'brand_facts.ndjson',
    table: 'brand_facts',
    columns: [
      'id',
      'kind',
      'slot',
      'value',
      'quote',
      'source_url',
      'source_kind',
      'status',
      'first_seen_at',
      'last_seen_at',
      'gone_at',
    ],
  },
  {
    file: 'reports.ndjson',
    table: 'reports',
    columns: ['id', 'title', 'template', 'date_from', 'date_to', 'payload', 'created_at'],
  },
  {
    file: 'ai_traffic_daily.csv',
    table: 'ga_ai_traffic_stats',
    columns: [
      'id',
      'date',
      'source',
      'platform',
      'landing_page',
      'sessions',
      'engaged_sessions',
      'key_events',
      'total_users',
      'transactions',
      'purchase_revenue',
      'engagement_duration_seconds',
    ],
  },
];

/** The workspace's own files ('workspace' scope only), first in the package. */
const WORKSPACE_SECTIONS = [
  {
    kind: 'organization',
    path: 'workspace/organization.csv',
    columns: ['id', 'name', 'slug', 'plan', 'created_at'],
  },
  {
    kind: 'members',
    path: 'workspace/members.csv',
    columns: ['id', 'full_name', 'email', 'role', 'brands', 'created_at'],
  },
  {
    kind: 'table',
    path: 'workspace/invitations.csv',
    table: 'invitations',
    scopeColumn: 'organization_id',
    columns: [
      'id',
      'email',
      'role',
      'status',
      'invited_by',
      'created_at',
      'expires_at',
      'accepted_at',
    ],
  },
  {
    kind: 'table',
    path: 'workspace/activity_log.csv',
    table: 'workspace_activity_log',
    // Without ip_address (00842): people's addresses stay on the page and in its own CSV.
    scopeColumn: 'organization_id',
    columns: [
      'id',
      'created_at',
      'actor_id',
      'brand_id',
      'action',
      'target_type',
      'target_id',
      'details',
    ],
  },
];

const BRAND_COLUMNS = [
  'id',
  'name',
  'slug',
  'industry',
  'description',
  'region',
  'language',
  'created_at',
];

const formatOf = (file) => (file.endsWith('.ndjson') ? 'ndjson' : 'csv');

/** Each month (UTC) from one date's to another's, both included, as YYYY-MM. */
export function monthsBetween(from, to) {
  const start = new Date(from);
  const end = new Date(to);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const months = [];
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  const endKey = end.getUTCFullYear() * 12 + end.getUTCMonth();
  while (y * 12 + m <= endKey) {
    months.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m += 1;
    if (m === 12) {
      m = 0;
      y += 1;
    }
  }
  return months;
}

/** A month's bounds, for created_at >= start and < end. */
export function monthBounds(month) {
  const [y, m] = month.split('-').map(Number);
  return {
    start: new Date(Date.UTC(y, m - 1, 1)).toISOString(),
    end: new Date(Date.UTC(y, m, 1)).toISOString(),
  };
}

/** A folder name for each brand: its slug, made unique (and safe) within the package. */
export function brandFolders(brands) {
  const used = new Set();
  const out = new Map();
  for (const b of brands) {
    let name =
      String(b.slug || b.name || 'brand')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'brand';
    if (used.has(name)) name = `${name}-${String(b.id).slice(0, 8)}`;
    used.add(name);
    out.set(b.id, name);
  }
  return out;
}

/**
 * The package's sections, in order, for an export and its brands (id, name,
 * slug, created_at; in the order the worker read them, by name). The same
 * job and brands always give the same list: a restart, and the download,
 * plan it again.
 * @returns {{ kind: string, path: string, format: 'csv'|'ndjson', columns?: string[],
 *   table?: string, order?: string[], scopeColumn?: string, brandId?: string, month?: string }[]}
 */
export function planSections(job, brands) {
  const sections = [];
  if (job.scope === 'workspace') {
    for (const s of WORKSPACE_SECTIONS) sections.push({ ...s, format: formatOf(s.path) });
  }
  const folders = brandFolders(brands);
  for (const brand of brands) {
    const dir = `brands/${folders.get(brand.id)}`;
    sections.push({
      kind: 'brand',
      path: `${dir}/brand.csv`,
      format: 'csv',
      columns: BRAND_COLUMNS,
      brandId: brand.id,
    });
    for (const spec of BRAND_TABLES) {
      if (spec.kind === 'answers') {
        const ext = job.format === 'ndjson' ? 'ndjson' : 'csv';
        for (const month of monthsBetween(brand.created_at, job.created_at)) {
          sections.push({
            kind: 'answers',
            path: `${dir}/answers/${month}.${ext}`,
            format: job.format === 'ndjson' ? 'ndjson' : 'csv',
            columns: ANSWER_HEADERS,
            brandId: brand.id,
            month,
          });
        }
        continue;
      }
      sections.push({
        kind: spec.kind ?? 'table',
        path: `${dir}/${spec.file}`,
        format: formatOf(spec.file),
        columns: spec.columns,
        table: spec.table,
        order: spec.order,
        scopeColumn: 'brand_id',
        brandId: brand.id,
      });
    }
  }
  return sections;
}

/** A value as one CSV cell: lists joined, objects as JSON. */
function cell(value) {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    return value.every((v) => v === null || typeof v !== 'object')
      ? value.join(', ')
      : JSON.stringify(value);
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

/** Rows as a section's text: CSV lines (no header) or NDJSON lines, its columns only. */
export function formatRows(rows, section) {
  const pick = (row) => Object.fromEntries(section.columns.map((c) => [c, row[c] ?? null]));
  if (section.format === 'ndjson') return rows.map((r) => `${JSON.stringify(pick(r))}\n`).join('');
  return csvRowLines(
    rows.map((r) => Object.fromEntries(section.columns.map((c) => [c, cell(r[c])]))),
    section.columns,
  );
}

/** An answer (answer-export.js exportRecord) as the answers' file gives it. */
export function formatAnswers(records, format) {
  if (format === 'ndjson') return records.map((r) => `${JSON.stringify(r)}\n`).join('');
  return csvRowLines(
    records.map((r) => ({
      ...r,
      citation_urls: r.citations.map((c) => c.url).join(', '),
      competitor_mentions: r.competitor_mentions
        .map((c) => `${c.name}:${c.mention_count}`)
        .join(', '),
    })),
    ANSWER_HEADERS,
  );
}

/** A CSV section's header line; NDJSON has none. */
export const headerLine = (section) =>
  section.format === 'csv' ? `${toCsv([], section.columns)}\n` : '';

/**
 * The files a section is in the .zip: its parts in groups of ENTRY_PARTS,
 * the first named as the section, the next `name_2.csv`, `name_3.csv`… A
 * section with no rows is one file (its header alone).
 * @returns {{ name: string, parts: string[] }[]}
 */
export function sectionEntries(section, parts = []) {
  if (parts.length === 0) return [{ name: section.path, parts: [] }];
  const entries = [];
  for (let i = 0; i < parts.length; i += ENTRY_PARTS) {
    const n = i / ENTRY_PARTS + 1;
    const name = n === 1 ? section.path : section.path.replace(/(\.[a-z]+)$/, `_${n}$1`);
    entries.push({ name, parts: parts.slice(i, i + ENTRY_PARTS) });
  }
  return entries;
}

/** What the package is called when it is downloaded. */
export function exportFileName(job, orgSlug) {
  const slug =
    String(orgSlug || 'workspace')
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'workspace';
  const day = String(job.ready_at || job.created_at || new Date().toISOString()).slice(0, 10);
  return `ansvisor-export_${slug}_${day}.zip`;
}

const FILE_NOTES = {
  'organization.csv': 'The workspace: name, plan and when it was created.',
  'members.csv': 'The team: name, e-mail, role and the brands each person reaches.',
  'invitations.csv': 'Invitations sent, accepted or not.',
  'activity_log.csv': 'The activity log: who changed what, and when.',
  'brand.csv': "The brand's details.",
  'domains.csv': "The brand's domains.",
  'platforms.csv': 'The AI platforms tracked for the brand.',
  'topics.csv': 'Topics.',
  'prompts.csv': 'Prompts, with their topic, platforms, regions and whether they are active.',
  'prompt_notes.csv': "Notes on prompts (prompt_id joins prompts.csv's id).",
  'prompt_target_urls.csv': 'Target pages set on prompts.',
  'competitors.csv': 'Competitors.',
  'trend_notes.csv': 'The notes your team wrote on the visibility trend, by day.',
  answers:
    'Every AI answer, one file a month (UTC): the prompt, platform, model, region, scores, sources (citation_urls), the competitors it names and the full answer.',
  'sentiment_overrides.csv': "Sentiment changed by hand (result_id joins an answer's id).",
  'daily_visibility.csv':
    'Daily totals per platform, model and region: the data behind the charts.',
  'action_center.ndjson': 'Action Center tasks, one JSON object a line.',
  'action_center_steps.csv': "Each Action Center task's steps (action_id joins its id).",
  'content_drafts.ndjson': 'Content drafts, with their full HTML.',
  'content_opportunities.ndjson': 'Content opportunities.',
  'page_opportunities.csv': 'Page opportunities from your analytics.',
  'site_audits.ndjson': 'Site audits and their scores.',
  'brand_facts.ndjson': 'Facts about the brand found on its site.',
  'reports.ndjson': 'Saved reports.',
  'ai_traffic_daily.csv': 'Visits from AI platforms (Google Analytics), daily.',
};

/**
 * The package's README.md: what it holds, file by file, and what it leaves
 * out. In English, as the files' column names.
 * @param {{ job: Record<string, any>, orgName?: string, brands: { id: string, name: string }[],
 *   sections: ReturnType<typeof planSections>, retentionMonths?: number }} input
 */
export function readmeText({ job, orgName, brands, sections, retentionMonths = 13 }) {
  const folders = brandFolders(brands);
  const lines = [
    '# Ansvisor data export',
    '',
    `Workspace: ${orgName || '—'}`,
    `Prepared: ${String(job.ready_at || job.created_at || '')
      .slice(0, 16)
      .replace('T', ' ')} UTC`,
    `Scope: ${job.scope === 'workspace' ? 'the whole workspace' : 'the brands listed below'}`,
    '',
    '## Brands',
    '',
    ...brands.map((b) => `- ${b.name} — brands/${folders.get(b.id)}/`),
    '',
    '## Files',
    '',
    'CSV files open in Excel and Google Sheets (UTF-8, comma-separated, a header first).',
    'NDJSON files hold one JSON object a line. Times are UTC. Ids join the files to each other.',
    'A file of more than 200,000 rows goes on in `name_2.csv`, `name_3.csv`… A cell that a',
    "spreadsheet would run as a formula starts with a ' so it shows as text.",
    '',
  ];
  const seen = new Set();
  for (const s of sections) {
    const base = s.kind === 'answers' ? 'answers' : s.path.split('/').pop();
    const where = s.kind === 'answers' ? s.path.replace(/[^/]+$/, '') : s.path;
    const key = s.kind === 'answers' ? where : s.path;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`- \`${where}\` — ${FILE_NOTES[base] ?? ''}`.trimEnd());
  }
  lines.push(
    '',
    '## Good to know',
    '',
    `- We keep each AI answer's full text for ${retentionMonths} months. Older answers keep their`,
    '  date, platform, scores, sources and competitors, with an empty `response`.',
    "- members.csv and the activity log hold people's names and e-mail addresses: personal",
    '  data. Share this package with care.',
    '- Left out: passwords, API keys, tokens and other secrets, connected accounts, billing',
    "  details, and Chat conversations (each person's own).",
    '',
  );
  return lines.join('\n');
}

/** The download link's signature: the app signs it for a person, this server checks it (CRON_SECRET). */
export function signDownload(id, userId, expires, secret) {
  return createHmac('sha256', secret)
    .update(`account-export:${id}:${userId}:${expires}`)
    .digest('hex');
}

/** True when the link is the app's, for that person, and still good. */
export function verifyDownload(id, userId, expires, signature, secret, now = Date.now()) {
  if (!secret || typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return false;
  if (typeof userId !== 'string' || userId.length === 0) return false;
  const exp = Number(expires);
  if (
    !Number.isInteger(exp) ||
    exp * 1000 < now ||
    exp * 1000 > now + 2 * DOWNLOAD_LINK_SECONDS * 1000
  ) {
    return false;
  }
  const want = Buffer.from(signDownload(id, userId, exp, secret), 'hex');
  const got = Buffer.from(signature, 'hex');
  return want.length === got.length && timingSafeEqual(want, got);
}
