import { MODEL_LABELS, platformLabel } from '@/config/platform-labels';
import { spreadsheetCell } from '@/lib/csv';

/**
 * A report as a person reads it in Google Sheets: named columns, dates as
 * dates and engines by their names. The CSV keeps its own column names and
 * values, for the tools that read it.
 */

/** The reports that export to Sheets: each names its spreadsheet (sheets.titles). */
export type SheetsView = 'prompts' | 'citations' | 'opportunities';

/** How the server writes a column: `text` wraps, a date is sent as `2026-12-26`, with ` 14:05` when it has a time. */
export type SheetColumnKind = 'plain' | 'text' | 'date' | 'datetime';

export interface SheetColumn {
  kind: SheetColumnKind;
  /** In pixels. */
  width: number;
}

/** Each export column's name, under sheets.columns. */
const COLUMN_LABELS: Record<string, string> = {
  text: 'prompt',
  topic: 'topic',
  category: 'category',
  platforms: 'platforms',
  models: 'platforms',
  regions: 'locations',
  is_active: 'active',
  created_at: 'added',
  demand: 'demand',
  intent: 'intent',
  ai_visibility_score: 'visibilityScore',
  visibility_rate: 'visibilityRate',
  visible_runs: 'visibleAnswers',
  avg_visibility: 'averageVisibility',
  total_mentions: 'mentions',
  total_citations: 'citations',
  runs: 'answers',
  last_run_at: 'lastRun',
  avg_citation_position: 'citationPosition',
  source: 'source',
  source_detail: 'sourceDetail',
  domain: 'domain',
  results_citing: 'answersCiting',
  usage_pct: 'share',
  url: 'url',
  title: 'title',
  answers_feeding: 'competitorAnswers',
  competitor_answers: 'competitorAnswers',
  also_cites_brand: 'alsoCitesBrand',
  answers_with_you: 'visibleAnswers',
  strength: 'strength',
  competitors: 'competitors',
  answers: 'answers',
  last_seen: 'lastSeen',
  page_count: 'pageCount',
  page_urls: 'pageUrls',
  prompt_count: 'promptCount',
  prompts: 'prompts',
  channel: 'channel',
  ours: 'yours',
  short: 'short',
  short_link: 'shortLink',
  cited_urls: 'citedUrls',
  citations_last_30_days: 'citationsLast30',
  citations_previous_30_days: 'citationsPrevious30',
  answers_naming_brand_pct: 'answersNamingBrand',
  domains: 'domains',
  community: 'community',
  threads: 'threads',
  top_thread: 'topThread',
  profile: 'profile',
  owner: 'owner',
  status: 'status',
  you_in_answers: 'youInAnswers',
  peak_day: 'peakDay',
  peak_week_citations: 'peakWeekCitations',
  last_cited: 'lastCited',
  latest_week_citations: 'latestWeekCitations',
  previous_week_citations: 'previousWeekCitations',
  decline_pct: 'decline',
  days: 'days',
  label: 'group',
  google_position: 'googlePosition',
  google_clicks: 'googleClicks',
  google_impressions: 'googleImpressions',
  ai_citations: 'aiCitations',
  ai_answers: 'aiAnswers',
  ai_platforms: 'platformCount',
  day_from: 'from',
  day_to: 'to',
  type: 'type',
  impact: 'impact',
  score: 'score',
  related_prompt: 'relatedPrompt',
  suggested_at: 'suggested',
  favorite: 'favorite',
};

/** A column that means something else in one report than in the others. */
const VIEW_LABELS: Partial<Record<SheetsView, Record<string, string>>> = {
  // A prompt's `category` is its topic; its models are what its platforms run.
  prompts: { category: 'topic', models: 'models' },
};

/** Ids that only another program can use. */
const HIDDEN = new Set(['topic_id', 'video_id']);

const DATES: Record<string, SheetColumnKind> = {
  created_at: 'date',
  suggested_at: 'date',
  last_seen: 'date',
  peak_day: 'date',
  last_cited: 'date',
  day_from: 'date',
  day_to: 'date',
  last_run_at: 'datetime',
};

/** Where a column's values already have names in web/messages, by report. */
const VALUE_NAMES: Record<SheetsView, Record<string, string>> = {
  prompts: { demand: 'promptDemand.level', intent: 'prompts.intent' },
  citations: {
    category: 'citations.categories',
    owner: 'citations.categories',
    status: 'citations.decay.status',
    you_in_answers: 'citations.page.gaps.status',
    label: 'citations.googleVsAi.label',
  },
  opportunities: { type: 'content.type', impact: 'content.impact', status: 'content.status' },
};

/** The period a column's name ends with (`runs_7d`), under sheets.periods. */
const PERIOD = /^(.+)_(24h|7d|30d|90d|custom)$/;

export interface SheetWords {
  /** A message by its full path, or null when there is none. */
  message: (path: string, values?: Record<string, string>) => string | null;
  /** The person's time zone. */
  timeZone: string;
}

/** `created_at` as "Created at": a column added without a name still reads. */
function plainName(column: string): string {
  const words = column.replaceAll('_', ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function sheetColumnName(view: SheetsView, column: string, words: SheetWords): string {
  const period = PERIOD.exec(column);
  const base = period ? period[1] : column;
  const key = VIEW_LABELS[view]?.[base] ?? COLUMN_LABELS[base];
  const name = (key && words.message(`sheets.columns.${key}`)) || plainName(base);
  const range = period && words.message(`sheets.periods.${period[2]}`);
  return range
    ? (words.message('sheets.columnInPeriod', { column: name, period: range }) ?? name)
    : name;
}

/** A moment as its day in the person's time zone, with its time when asked; a day stays as it is. */
function sheetDate(value: string, kind: SheetColumnKind, timeZone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return value;
  // Swedish writes a date as 2026-12-26 14:05, which the server reads back.
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(kind === 'datetime' ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(at);
}

function sheetValue(
  view: SheetsView,
  column: string,
  value: unknown,
  words: SheetWords,
): string | number | boolean {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') {
    return words.message(value ? 'sheets.yes' : 'sheets.no') ?? value;
  }
  if (typeof value !== 'string') return spreadsheetCell(value);
  if (DATES[column]) return sheetDate(value, DATES[column], words.timeZone);
  if (column === 'platforms' || column === 'models') {
    const name = (id: string) =>
      column === 'models' ? (MODEL_LABELS[id] ?? platformLabel(id)) : platformLabel(id);
    return value.split(', ').map(name).join(', ');
  }
  const names = VALUE_NAMES[view][column];
  // Only a slug has a name; an owner that is a competitor's own name stays.
  if (names && /^[a-zA-Z_-]+$/.test(value)) {
    const label = words.message(`${names}.${value}`);
    if (label) return label;
  }
  return spreadsheetCell(value);
}

const MIN_WIDTH = 90;
const MAX_WIDTH = 420;
/** Rows read to size a column: enough to see its usual text. */
const SIZED_ROWS = 200;

/** Wide enough for the column's name in bold and its values, within limits. */
function columnWidth(name: string, values: (string | number | boolean)[]): number {
  const longest = values
    .slice(0, SIZED_ROWS)
    .flatMap((value) => String(value).split('\n'))
    .reduce((max, line) => Math.max(max, line.length * 7), name.length * 8);
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, longest + 20));
}

export function sheetTable(
  view: SheetsView,
  { headers, rows }: { headers: string[]; rows: Record<string, unknown>[] },
  words: SheetWords,
): { values: (string | number | boolean)[][]; columns: SheetColumn[] } {
  const shown = headers.filter(
    (column) =>
      !HIDDEN.has(column) &&
      // Prompts tracked in the engines' own apps have no models to name.
      !(view === 'prompts' && column === 'models' && rows.every((row) => !row[column])),
  );
  const names = shown.map((column) => sheetColumnName(view, column, words));
  const body = rows.map((row) =>
    shown.map((column) => sheetValue(view, column, row[column], words)),
  );
  return {
    values: [names, ...body],
    columns: shown.map((column, index) => {
      const width = columnWidth(
        names[index],
        body.map((row) => row[index]),
      );
      return { kind: DATES[column] ?? (width === MAX_WIDTH ? 'text' : 'plain'), width };
    }),
  };
}
