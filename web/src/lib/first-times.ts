import { brandDayNumber } from '@/lib/insights-value-cards';

/**
 * A brand's first times in AI (#3849), on Visibility › Overview: the first
 * AI bot that read its site, the first answer that names it, the first that
 * cites its site and the first visit from an AI answer, since the brand was
 * added. The database finds each once and keeps it (read_brand_first_times,
 * 00713); this reads its answer and says how the card shows.
 */

/** The four, in the card's order. */
export const FIRST_TIME_KINDS = ['bot', 'mention', 'citation', 'visit'] as const;
export type FirstTimeKind = (typeof FIRST_TIME_KINDS)[number];

/** A brand this young (in days) sees the whole card; an older one, a line. */
export const FIRST_TIMES_CARD_DAYS = 30;
/** With all four reached, the card stays this many days after the last. */
export const FIRST_TIMES_DONE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a first time shows of itself; each is null when it isn't known. */
export interface FirstTimeProof {
  /** The answer and its prompt, for a mention or a citation; null once deleted. */
  resultId: string | null;
  promptId: string | null;
  prompt: string | null;
  /** The engine that answered, or the assistant the visit came from. */
  platform: string | null;
  model: string | null;
  region: string | null;
  /** The brand's place among the brands named, or its page's among the sources. */
  position: number | null;
  /** How many tracked brands the answer names. */
  of: number | null;
  /** The answer's words around the brand's name, and whether they are cut. */
  quote: string | null;
  quoteStart: boolean;
  quoteEnd: boolean;
  /** The cited page's address. */
  url: string | null;
  /** The bot's key (lib/ai-bot-names.ts), its type and the server's answer. */
  bot: string | null;
  botType: string | null;
  status: number | null;
  /** The page read or visited: its path. */
  page: string | null;
  /** What saw the visit. */
  source: 'snippet' | 'google_analytics' | null;
}

export interface FirstTime {
  /** When it happened (ISO); its day's start when `dayOnly`. */
  at: string;
  dayOnly: boolean;
  proof: FirstTimeProof;
}

export interface FirstTimes {
  /** When the brand was added: nothing before it counts. */
  since: string;
  botsConnected: boolean;
  visitsConnected: boolean;
  first: Partial<Record<FirstTimeKind, FirstTime>>;
}

/** What the card reads: the first times and how the person keeps the card. */
export interface FirstTimesRead {
  /** Null for a brand without them (the demo brand). */
  times: FirstTimes | null;
  /** The person folded the card, or opened an older brand's line. */
  closed: boolean;
  open: boolean;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : null);
const count = (value: unknown) => (typeof value === 'number' && value > 0 ? value : null);

function parseProof(value: unknown): FirstTimeProof {
  const p = isObject(value) ? value : {};
  return {
    resultId: text(p.result_id),
    promptId: text(p.prompt_id),
    prompt: text(p.prompt),
    platform: text(p.platform),
    model: text(p.model),
    region: text(p.region),
    position: count(p.position),
    of: count(p.of),
    quote: text(p.quote),
    quoteStart: p.quote_start === true,
    quoteEnd: p.quote_end === true,
    url: text(p.url),
    bot: text(p.bot),
    botType: text(p.type),
    status: count(p.status),
    page: text(p.page),
    source: p.source === 'snippet' || p.source === 'google_analytics' ? p.source : null,
  };
}

/** read_brand_first_times' answer; null when there is none (the demo brand). */
export function parseFirstTimes(value: unknown): FirstTimes | null {
  if (!isObject(value)) return null;
  const since = text(value.since);
  if (!since || Number.isNaN(Date.parse(since))) return null;
  const rows = isObject(value.first) ? value.first : {};
  const first: FirstTimes['first'] = {};
  for (const kind of FIRST_TIME_KINDS) {
    const row = rows[kind];
    if (!isObject(row)) continue;
    const at = text(row.at);
    if (!at || Number.isNaN(Date.parse(at))) continue;
    first[kind] = { at, dayOnly: row.day_only === true, proof: parseProof(row.proof) };
  }
  return {
    since,
    botsConnected: value.bots_connected === true,
    visitsConnected: value.visits_connected === true,
    first,
  };
}

/** Whole days from the brand's first day to `at` (UTC days, as its day number counts); 0 on it. */
export function daysAfterStart(at: string, since: string): number {
  return Math.max(0, Math.floor(Date.parse(at) / DAY_MS) - Math.floor(Date.parse(since) / DAY_MS));
}

/** How many of the four are reached. */
export function reachedCount(times: FirstTimes): number {
  return FIRST_TIME_KINDS.filter((kind) => times.first[kind]).length;
}

/** The last of the four, once all are reached; null before. */
export function lastReachedAt(times: FirstTimes): string | null {
  const all = FIRST_TIME_KINDS.map((kind) => times.first[kind]?.at);
  if (all.some((at) => !at)) return null;
  return (all as string[]).reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** The day the finished card leaves (ISO); null while one of the four is missing. */
export function leavesAt(times: FirstTimes): string | null {
  const last = lastReachedAt(times);
  return last && new Date(Date.parse(last) + FIRST_TIMES_DONE_DAYS * DAY_MS).toISOString();
}

/** The whole card, its one line, or nothing. */
export type FirstTimesShape = 'card' | 'line' | 'none';

/**
 * How the brand's first times show, before the person's own choice: the card
 * while it is young, or for a week after the last of the four; then nothing
 * once all are reached, and one line while something is missing.
 */
export function firstTimesShape(times: FirstTimes, now: number): FirstTimesShape {
  const leaves = leavesAt(times);
  if (leaves) return now < Date.parse(leaves) ? 'card' : 'none';
  const day = brandDayNumber(times.since, now);
  return day !== null && day <= FIRST_TIMES_CARD_DAYS ? 'card' : 'line';
}

/** The shape as the person keeps it: a card they folded is a line, a line they opened a card. */
export function shownShape(
  shape: FirstTimesShape,
  { closed, open }: Pick<FirstTimesRead, 'closed' | 'open'>,
): FirstTimesShape {
  if (shape === 'card') return closed ? 'line' : 'card';
  if (shape === 'line') return open ? 'card' : 'line';
  return 'none';
}

/**
 * Where a step stands: reached; `off`, its source isn't connected, so it
 * can't be seen; `locked`, the plan has no AI bot report; or not yet.
 */
export type FirstTimeState = 'done' | 'off' | 'locked' | 'wait';

export function firstTimeState(
  kind: FirstTimeKind,
  times: FirstTimes,
  botsInPlan: boolean,
): FirstTimeState {
  if (times.first[kind]) return 'done';
  if (kind === 'bot' && !times.botsConnected) return botsInPlan ? 'off' : 'locked';
  if (kind === 'visit' && !times.visitsConnected) return 'off';
  return 'wait';
}

/**
 * The step to do next: the visits' source when it isn't connected (the
 * easiest to add, and nothing is seen without it), else the first one not
 * reached that the plan has; null when none is left.
 */
export function nextFirstTime(times: FirstTimes, botsInPlan: boolean): FirstTimeKind | null {
  const state = (kind: FirstTimeKind) => firstTimeState(kind, times, botsInPlan);
  if (state('visit') === 'off') return 'visit';
  return FIRST_TIME_KINDS.find((kind) => ['wait', 'off'].includes(state(kind))) ?? null;
}

/** The furthest of the four reached, which the card's title says; null before any. */
export function furthestFirstTime(times: FirstTimes): FirstTimeKind | null {
  return [...FIRST_TIME_KINDS].reverse().find((kind) => times.first[kind]) ?? null;
}

/** An answer's words as plain text: its Markdown marks, links and line breaks gone. */
export function plainQuote({
  quote,
  quoteStart,
  quoteEnd,
}: Pick<FirstTimeProof, 'quote' | 'quoteStart' | 'quoteEnd'>): string | null {
  if (!quote) return null;
  let words = quote
    // Links and images keep their words; one cut at either end goes.
    .replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Cut inside a word: from the next one, to the last whole one.
  if (!quoteStart) words = words.replace(/^\S*\s/, '');
  if (!quoteEnd) words = words.replace(/\s\S*$/, '');
  if (!words) return null;
  return `${quoteStart ? '' : '…'}${words}${quoteEnd ? '' : '…'}`;
}

/** The text in parts, the brand's name marked, for the quote. */
export function markName(text: string, name: string): { text: string; marked: boolean }[] {
  const at = name ? text.toLowerCase().indexOf(name.toLowerCase()) : -1;
  if (at < 0) return [{ text, marked: false }];
  return [
    { text: text.slice(0, at), marked: false },
    { text: text.slice(at, at + name.length), marked: true },
    { text: text.slice(at + name.length), marked: false },
  ].filter((part) => part.text);
}

/** A cited page as the card names it: its path, or its host for the home page. */
export function citedPage(url: string | null): string | null {
  if (!url) return null;
  try {
    const { host, pathname } = new URL(url);
    let path = pathname;
    try {
      path = decodeURIComponent(pathname);
    } catch {
      // A malformed escape stays as it came.
    }
    return path === '/' ? host.replace(/^www\./, '') : path;
  } catch {
    return url;
  }
}
