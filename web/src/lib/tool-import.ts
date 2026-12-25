/**
 * Bringing prompts and competitors from another AI visibility tool's CSV or
 * Excel file (#3841), on top of Bulk import (lib/prompt-import): what each of
 * the file's columns holds, the files known by their headers, and the rows
 * read into prompts (with topic, tags and countries) and competitors.
 *
 * Any file works: columns are matched by their names, and the person corrects
 * the match. A tool gets a preset only when its own documentation (or public
 * code) lists the file's columns; `source` says where. Past scores are never
 * read: each tool counts differently.
 *
 * Pure, so the dialog's preview and the tests read the same rows. The server
 * checks the texts, locations, platforms and the plan's limit again
 * (importPrompts, addCompetitors).
 */

import { ALL_COUNTRY_CODES } from '@/config/markets';
import { normalizeCompetitorDomain } from '@/lib/competitor-list';
import { countryName } from '@/lib/tracking-countries';
import { isValidLocation, regionLabel } from '@/lib/region';
import { normalizeTags } from '@/lib/prompt-tags';
import { MAX_IMPORT_ROWS, MAX_TOPIC_LENGTH, parseTagCell, promptKey } from '@/lib/prompt-import';

/** What a column can hold; null: it isn't brought. */
export const IMPORT_FIELDS = [
  'prompt',
  'topic',
  'tags',
  'country',
  'competitor',
  'competitorDomain',
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

/** Competitors read from one file; past it, a wrong column was matched. */
export const MAX_IMPORT_COMPETITORS = 100;
/** Rows looked at for the header, so a title above it doesn't hide it. */
const HEADER_SEARCH_ROWS = 10;

export interface ImportTool {
  /** Its short name in an address, for a link that picks it (`?from=`). */
  id: string;
  name: string;
}

/** The tools on our compare page, A to Z. Names stay as their makers write them. */
export const IMPORT_TOOLS: readonly ImportTool[] = [
  { id: 'ahrefs', name: 'Ahrefs' },
  { id: 'airops', name: 'AirOps' },
  { id: 'athenahq', name: 'AthenaHQ' },
  { id: 'bluefish', name: 'Bluefish' },
  { id: 'brantial', name: 'Brantial' },
  { id: 'cognizo', name: 'Cognizo' },
  { id: 'conductor', name: 'Conductor' },
  { id: 'evertune', name: 'Evertune' },
  { id: 'gauge', name: 'Gauge' },
  { id: 'geogenie', name: 'GeoGenie' },
  { id: 'getcito', name: 'GetCito' },
  { id: 'llm-pulse', name: 'LLM Pulse' },
  { id: 'maya-ai', name: 'Maya AI' },
  { id: 'opttab', name: 'Opttab' },
  { id: 'otterly', name: 'Otterly' },
  { id: 'peec-ai', name: 'Peec AI' },
  { id: 'profound', name: 'Profound' },
  { id: 'promptwatch', name: 'Promptwatch' },
  { id: 'ranketta', name: 'Ranketta' },
  { id: 'scrunch', name: 'Scrunch' },
  { id: 'searchable', name: 'Searchable' },
  { id: 'semrush', name: 'Semrush' },
  { id: 'similarweb', name: 'Similarweb' },
  { id: 'surfer', name: 'Surfer' },
  { id: 'visby-ai', name: 'Visby AI' },
];
/** "Another tool": any file, by its columns' names. */
export const OTHER_TOOL = 'other';

interface ToolPreset {
  tool: string;
  /** Headers the file must have to be this one; its other columns may vary by version. */
  requires: readonly string[];
  /** Which header holds what. A header not listed isn't brought. */
  fields: Readonly<Record<string, ImportField>>;
  /** The topic cell lists several, split on this: the first is the topic, the rest tags. */
  topicSeparator?: string;
  /** Rows left out: the tool's own row for your brand in a competitor file. */
  skipWhen?: { header: string; value: string };
  /** Where the columns are listed. */
  source: string;
}

/** Files known by their headers. Read on 25 Dec 2026 from the pages named. */
export const TOOL_PRESETS: readonly ToolPreset[] = [
  {
    // Prompts › Export as CSV. Older files lack some of the score columns.
    tool: 'otterly',
    requires: ['Prompt', 'Country', 'Tags', 'Intent Volume'],
    fields: { Prompt: 'prompt', Country: 'country', Tags: 'tags' },
    source: 'https://help.otterly.ai/can-i-export-my-data-and-reports',
  },
  {
    // Settings › Exports, prompts.
    tool: 'scrunch',
    requires: ['Prompt', 'Persona Name', 'Key Topics', 'Tags'],
    fields: { Prompt: 'prompt', 'Key Topics': 'topic', Tags: 'tags' },
    topicSeparator: ',',
    source: 'https://helpcenter.scrunchai.com/en/articles/13225029-exporting-data-from-scrunch',
  },
  {
    // Answer Engine Insights › Prompts › Export.
    tool: 'profound',
    requires: ['Prompt', 'Topic', 'Tags', 'Citation Share'],
    fields: { Prompt: 'prompt', Topic: 'topic', Tags: 'tags' },
    source: 'https://docs.tryprofound.com/answer-engine-insights/export-prompts-and-topics',
  },
  {
    // The file its own upload takes.
    tool: 'profound',
    requires: ['Topic', 'Prompt', 'Regions', 'Analysis Types'],
    fields: { Prompt: 'prompt', Topic: 'topic', Tags: 'tags', Regions: 'country' },
    source: 'https://docs.tryprofound.com/answer-engine-insights/prompt-designer',
  },
  {
    // Insights › Prompts › Export CSV.
    tool: 'airops',
    requires: ['Prompt', 'Topic', 'Tags', 'Query Fanouts'],
    fields: { Prompt: 'prompt', Topic: 'topic', Tags: 'tags' },
    source: 'https://docs.airops.com/insights/prompts/your-prompts',
  },
  {
    // Prompts export, from its public code.
    tool: 'getcito',
    requires: ['text', 'topic_id', 'category', 'regions'],
    fields: { text: 'prompt', category: 'topic', regions: 'country' },
    source:
      'https://github.com/ai-search-guru/getcito-worlds-first-open-source-aio-aeo-or-geo-tool',
  },
  {
    // Competitors export, from its public code. It has your own brand's row too.
    tool: 'getcito',
    requires: ['name', 'is_own_brand'],
    fields: { name: 'competitor' },
    skipWhen: { header: 'is_own_brand', value: 'true' },
    source:
      'https://github.com/ai-search-guru/getcito-worlds-first-open-source-aio-aeo-or-geo-tool',
  },
  {
    // Responses export: one row per answer, so a prompt repeats.
    tool: 'promptwatch',
    requires: ['Prompt', 'Prompt Topics', 'Prompt Tags', 'Monitor'],
    fields: { Prompt: 'prompt', 'Prompt Topics': 'topic', 'Prompt Tags': 'tags' },
    source: 'https://promptwatch.com/docs/academy/exporting-your-data',
  },
  {
    // The file its own upload takes.
    tool: 'peec-ai',
    requires: ['Prompts', 'Location', 'Topic', 'Tag 1'],
    fields: {
      Prompts: 'prompt',
      Location: 'country',
      Topic: 'topic',
      'Tag 1': 'tags',
      'Tag 2': 'tags',
      'Persona (also a tag)': 'tags',
    },
    source: 'https://docs.peec.ai/setting-up-your-prompts',
  },
  {
    // The file its own upload takes.
    tool: 'searchable',
    requires: ['prompt', 'topic', 'type', 'intent', 'country'],
    fields: { prompt: 'prompt', topic: 'topic', country: 'country' },
    topicSeparator: ';',
    source: 'https://docs.searchable.com/using-searchable/working-with-prompts',
  },
  {
    // The file its own upload takes; location is a city saved there.
    tool: 'llm-pulse',
    requires: ['prompt', 'country', 'language', 'tags'],
    fields: { prompt: 'prompt', country: 'country', tags: 'tags' },
    source: 'https://llmpulse.ai/help-center/how-to-add-prompts-to-a-project',
  },
  {
    // The file its own upload takes; its docs say an export uploads as it is.
    tool: 'maya-ai',
    requires: ['prompt', 'country', 'language', 'labels'],
    fields: { prompt: 'prompt', country: 'country', labels: 'tags' },
    source: 'https://help.withmaya.ai/prompt-lab/managing-prompts',
  },
  {
    // The file its own upload takes: the tool has no prompt export.
    tool: 'opttab',
    requires: ['Prompt Text', 'Location', 'Topic', 'Refresh Cycle'],
    fields: {
      'Prompt Text': 'prompt',
      Location: 'country',
      Topic: 'topic',
      Tag: 'tags',
      'Sub-tag': 'tags',
    },
    source: 'https://docs.opttab.com/monitor/add-prompts',
  },
];

// ─── Columns ──────────────────────────────────────────────────────────────────

/** A header as two are compared: case, punctuation and spacing aside. */
const headerKey = (header: string) =>
  header
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Names a column goes by in any tool's file, whole names only: "Competitor Mentions" is a score. */
const ALIASES: Record<ImportField, ReadonlySet<string>> = {
  prompt: new Set([
    'prompt',
    'prompts',
    'prompt text',
    'prompt name',
    'base prompt',
    'question',
    'questions',
    'query',
    'queries',
    'search query',
  ]),
  topic: new Set([
    'topic',
    'topics',
    'topic name',
    'prompt topic',
    'prompt topics',
    'category',
    'cluster',
    'theme',
  ]),
  tags: new Set(['tag', 'tags', 'prompt tags', 'label', 'labels']),
  country: new Set([
    'country',
    'countries',
    'country code',
    'market',
    'markets',
    'region',
    'regions',
    'location',
    'locations',
  ]),
  competitor: new Set(['competitor', 'competitors', 'competitor name', 'rival', 'rivals']),
  competitorDomain: new Set([
    'competitor website',
    'competitor domain',
    'competitor url',
    'competitor site',
    'rival site',
    'rival website',
  ]),
};
/** In a file with no prompts, a name beside a website is a competitor. */
const NAME_HEADERS = new Set(['name', 'brand', 'brand name', 'company']);
const SITE_HEADERS = new Set(['website', 'domain', 'url', 'site']);

export interface ColumnMatch {
  /** Where the header is; -1 when the file has none. */
  headerRow: number;
  headers: string[];
  /** What each column holds, by place. */
  fields: (ImportField | null)[];
  /** The preset whose headers the file has; null when matched by name. */
  preset: ToolPreset | null;
}

/** Only tags may come from several columns ("Tag 1", "Tag 2"). */
function onePerField(fields: (ImportField | null)[]): (ImportField | null)[] {
  const seen = new Set<ImportField>();
  return fields.map((field) => {
    if (!field || field === 'tags') return field;
    if (seen.has(field)) return null;
    seen.add(field);
    return field;
  });
}

function fieldsByName(headers: string[]): (ImportField | null)[] {
  const keys = headers.map(headerKey);
  const fields = onePerField(
    keys.map((key) => {
      if (/^tag \d+$/.test(key)) return 'tags';
      return IMPORT_FIELDS.find((field) => ALIASES[field].has(key)) ?? null;
    }),
  );
  if (fields.includes('prompt') || fields.includes('competitor')) return fields;
  const site = keys.findIndex((key) => SITE_HEADERS.has(key));
  const name = keys.findIndex((key) => NAME_HEADERS.has(key));
  if (name === -1 || site === -1) return fields;
  return keys.map((_, i) => (i === name ? 'competitor' : i === site ? 'competitorDomain' : null));
}

/**
 * What the columns hold, to start with: the picked tool's file when the
 * headers are its own, else by the columns' names. The header may sit under a
 * title. A file of one column with no known name has no header: it is a list
 * of prompts, as Bulk import reads one.
 */
export function matchColumns(sheet: string[][], tool: string): ColumnMatch {
  const top = sheet.slice(0, HEADER_SEARCH_ROWS);
  for (const [headerRow, headers] of top.entries()) {
    const keys = headers.map(headerKey);
    const preset = TOOL_PRESETS.find(
      (p) => p.tool === tool && p.requires.every((h) => keys.includes(headerKey(h))),
    );
    if (!preset) continue;
    const byKey = new Map(Object.entries(preset.fields).map(([h, f]) => [headerKey(h), f]));
    return {
      headerRow,
      headers,
      fields: onePerField(keys.map((key) => byKey.get(key) ?? null)),
      preset,
    };
  }
  const width = Math.max(1, ...sheet.map((row) => row.length));
  const known = top.findIndex((row) => {
    const fields = fieldsByName(row);
    return fields.includes('prompt') || fields.includes('competitor');
  });
  if (known === -1 && width === 1) {
    return { headerRow: -1, headers: [''], fields: ['prompt'], preset: null };
  }
  const headerRow = Math.max(0, known);
  const headers = Array.from({ length: width }, (_, i) => sheet[headerRow]?.[i] ?? '');
  return { headerRow, headers, fields: fieldsByName(headers), preset: null };
}

/** One column's match changed by hand: a field held by another column moves here (tags may repeat). */
export function setColumnField(
  match: ColumnMatch,
  column: number,
  field: ImportField | null,
): ColumnMatch {
  return {
    ...match,
    fields: match.fields.map((held, i) => {
      if (i === column) return field;
      return field && field !== 'tags' && held === field ? null : held;
    }),
  };
}

/** A column's first filled cell, shown beside its name. */
export function columnExample(sheet: string[][], match: ColumnMatch, column: number): string {
  const row = sheet.slice(match.headerRow + 1).find((r) => (r[column] ?? '').trim() !== '');
  return (row?.[column] ?? '').trim();
}

// ─── Cells ────────────────────────────────────────────────────────────────────

/** A cell as text; the ' some exports put before = + - @ is dropped. */
const cellText = (cell: string | undefined) =>
  (cell ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^'(?=[=+\-@])/, '');

/** Names a country goes by beside its own. */
const COUNTRY_NAMES: Readonly<Record<string, string>> = {
  uk: 'GB',
  usa: 'US',
  'united states of america': 'US',
  'great britain': 'GB',
  england: 'GB',
  turkey: 'TR',
  korea: 'KR',
  uae: 'AE',
  holland: 'NL',
};

const foldName = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const namesByLocale = new Map<string, Map<string, string>>();

/** Every country's code by its English name and its name in the reader's language. */
function countryNames(locale: string): Map<string, string> {
  let names = namesByLocale.get(locale);
  if (!names) {
    names = new Map();
    for (const code of ALL_COUNTRY_CODES) {
      for (const name of [countryName(code), regionLabel(code), regionLabel(code, locale)]) {
        names.set(foldName(name), code);
      }
    }
    for (const [name, code] of Object.entries(COUNTRY_NAMES)) names.set(name, code);
    namesByLocale.set(locale, names);
  }
  return names;
}

/**
 * A country cell as location codes: "US", "uk", "United States", "Turkey", or
 * several split on commas, semicolons or "|". `unknown`: it names something
 * that is no country we track ("Global").
 */
export function parseCountryCell(
  cell: string,
  locale: string = 'en',
): { regions: string[]; unknown: boolean } {
  const names = countryNames(locale);
  const read = (part: string): string | null => {
    const named = names.get(foldName(part));
    if (named) return named;
    const code = part.trim().toUpperCase();
    return isValidLocation(code) ? code : null;
  };
  const text = cellText(cell);
  if (!text) return { regions: [], unknown: false };
  // Whole first: some names have a comma of their own.
  const whole = read(text);
  if (whole) return { regions: [whole], unknown: false };
  const codes = text
    .split(/[,;|]/)
    .filter((part) => part.trim())
    .map(read);
  const regions = [...new Set(codes.filter((code): code is string => code !== null))];
  return { regions, unknown: codes.includes(null) };
}

/** What follows a comma inside one company's name: "Acme, Inc.". */
const COMPANY_SUFFIX = /^(inc|llc|ltd|co|corp|gmbh|plc|sa|ag|bv|as|a\.ş)\.?$/i;

function competitorNames(cell: string): string[] {
  const names: string[] = [];
  for (const part of cell.split(/[,;|]/).map((p) => p.trim())) {
    if (!part) continue;
    if (names.length > 0 && COMPANY_SUFFIX.test(part)) names[names.length - 1] += `, ${part}`;
    else names.push(part);
  }
  return names;
}

/** A website cell as a bare domain; empty when it isn't one. */
export function competitorSite(cell: string): string {
  const domain = normalizeCompetitorDomain(cell)
    .replace(/[/?#].*$/, '')
    .toLowerCase();
  return /^[^\s.]+(\.[^\s.]+)+$/.test(domain) ? domain : '';
}

// ─── Rows ─────────────────────────────────────────────────────────────────────

export interface ToolPromptRow {
  /** 1-based row number in the file, header excluded: the first one with this text. */
  row: number;
  text: string;
  topic: string | null;
  tags: string[];
  /** The countries the file asks it in; empty: the brand's location. */
  regions: string[];
}

export interface ToolCompetitor {
  name: string;
  domain: string;
}

export interface ToolRows {
  prompts: ToolPromptRow[];
  competitors: ToolCompetitor[];
  /** Rows joined into an earlier one with the same prompt. */
  joined: number;
  /** Prompts with a country we don't track, asked in the brand's location (or their others). */
  unknownCountries: number;
  /** Rows past `maxRows`, not read. */
  truncated: number;
  /** Competitors past MAX_IMPORT_COMPETITORS, not read. */
  competitorsLeftOut: number;
}

/**
 * The file's rows as prompts and competitors. A prompt in several rows (one
 * per country, platform or day in many exports) becomes one, with all of
 * their countries and tags and the first topic given.
 */
export function readToolRows(
  sheet: string[][],
  match: ColumnMatch,
  options: { locale?: string; brandName?: string; maxRows?: number } = {},
): ToolRows {
  const { locale = 'en', brandName = '', maxRows = MAX_IMPORT_ROWS } = options;
  const body = sheet.slice(match.headerRow + 1);
  const at = (field: ImportField) => match.fields.indexOf(field);
  const [prompt, topic, country, rival, rivalSite] = [
    at('prompt'),
    at('topic'),
    at('country'),
    at('competitor'),
    at('competitorDomain'),
  ];
  const tagColumns = match.fields.flatMap((field, i) => (field === 'tags' ? [i] : []));
  const skip = match.preset?.skipWhen;
  const skipColumn = skip
    ? match.headers.findIndex((h) => headerKey(h) === headerKey(skip.header))
    : -1;
  const separator = match.preset?.topicSeparator;

  const prompts: ToolPromptRow[] = [];
  const byText = new Map<string, ToolPromptRow>();
  const unknown = new Set<ToolPromptRow>();
  const competitors: ToolCompetitor[] = [];
  const byName = new Map<string, ToolCompetitor>();
  let joined = 0;

  const addCompetitor = (rawName: string, domain: string) => {
    const name = rawName || domain;
    const key = foldName(name);
    if (!key || key === foldName(brandName)) return;
    const known =
      byName.get(key) ?? (domain ? competitors.find((c) => c.domain === domain) : undefined);
    if (known) {
      known.domain ||= domain;
      return;
    }
    const added = { name, domain };
    byName.set(key, added);
    competitors.push(added);
  };

  body.slice(0, maxRows).forEach((cells, i) => {
    if (skip && cellText(cells[skipColumn]).toLowerCase() === skip.value) return;

    if (rival !== -1 || rivalSite !== -1) {
      const nameCell = rival === -1 ? '' : cellText(cells[rival]);
      const siteCell = rivalSite === -1 ? '' : cellText(cells[rivalSite]);
      const names = competitorNames(nameCell);
      const sites = siteCell.split(/[,;|]/).map((site) => competitorSite(site));
      if (names.length > 1 && sites.length > 1 && names.length !== sites.length) {
        // Which site is whose can't be told: the names alone.
        names.forEach((name) => addCompetitor(name, ''));
      } else if (names.length > 1) {
        names.forEach((name, n) => addCompetitor(name, sites.length > 1 ? sites[n] : ''));
      } else if (names.length === 0) {
        sites.forEach((site) => addCompetitor('', site));
      } else {
        addCompetitor(names[0], sites[0]);
      }
    }
    if (prompt === -1) return;

    const text = cellText(cells[prompt]);
    // A row that only names a competitor is no prompt left empty.
    if (!text && rival !== -1 && cellText(cells[rival])) return;

    const topicCell = topic === -1 ? '' : cellText(cells[topic]);
    const topics = (separator ? topicCell.split(separator) : [topicCell])
      .map((name) => name.trim().slice(0, MAX_TOPIC_LENGTH).trim())
      .filter(Boolean);
    const tags = [...tagColumns.flatMap((c) => parseTagCell(cells[c] ?? '')), ...topics.slice(1)];
    const read = parseCountryCell(country === -1 ? '' : (cells[country] ?? ''), locale);

    const key = promptKey(text);
    const known = text ? byText.get(key) : undefined;
    if (known) {
      joined += 1;
      known.topic ??= topics[0] ?? null;
      known.tags = normalizeTags([...known.tags, ...tags]);
      known.regions = [...new Set([...known.regions, ...read.regions])];
      if (read.unknown) unknown.add(known);
      return;
    }
    const row: ToolPromptRow = {
      row: i + 1,
      text,
      topic: topics[0] ?? null,
      tags: normalizeTags(tags),
      regions: read.regions,
    };
    if (text) byText.set(key, row);
    if (text && read.unknown) unknown.add(row);
    prompts.push(row);
  });

  return {
    prompts,
    competitors: competitors.slice(0, MAX_IMPORT_COMPETITORS),
    joined,
    unknownCountries: unknown.size,
    truncated: Math.max(0, body.length - maxRows),
    competitorsLeftOut: Math.max(0, competitors.length - MAX_IMPORT_COMPETITORS),
  };
}
