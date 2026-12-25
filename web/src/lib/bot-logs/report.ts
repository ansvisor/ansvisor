import { AI_BOT_NAMES, AI_BOT_TYPES, type BotType } from '@/lib/ai-bot-names';
import { createLineReader } from './lines';

/**
 * What an access log says about AI bots (#3837): who came, what they opened
 * and where they got an error. The groups and the errors are the AI bot
 * report's (ai_bot_errors, 00704), but a bot counts by its name alone: only
 * the server knows the addresses each company publishes.
 */

export type ErrorKind = 'blocked' | 'missing' | 'server';
export const ERROR_KINDS: ErrorKind[] = ['blocked', 'missing', 'server'];
/** User fetch first: a person was asking an AI at that moment. */
export const TYPE_ORDER: BotType[] = ['user', 'search', 'training'];

const ANSWERS = ['opened', 'redirected', ...ERROR_KINDS, 'other', 'none'] as const;
export type Answer = (typeof ANSWERS)[number];

export function answerOf(status: number | null): Answer {
  if (status === null) return 'none';
  if ((status >= 200 && status < 300) || status === 304) return 'opened';
  if (status >= 300 && status < 400) return 'redirected';
  if (status === 401 || status === 403 || status === 429) return 'blocked';
  if (status === 404 || status === 410) return 'missing';
  return status >= 500 ? 'server' : 'other';
}

/** Files a bot asks every site for: a site without one has nothing to fix. */
const OPTIONAL =
  /^\/(robots\.txt|llms\.txt|llms-full\.txt|ads\.txt|favicon\.ico|sitemap\.xml|sitemap_index\.xml|\.well-known\/.*)$/;

const kindOf = (page: string, status: number | null): ErrorKind | null => {
  const answer = answerOf(status);
  if (answer === 'missing') return OPTIONAL.test(page) ? null : 'missing';
  return answer === 'blocked' || answer === 'server' ? answer : null;
};

// A name stands on its own in the user agent, as the server matches it (ai-bots.js).
const BOTS = Object.entries(AI_BOT_NAMES).map(([key, name]) => ({
  key,
  re: new RegExp(`(^|[^a-z0-9-])${name}([^a-z0-9-]|$)`, 'i'),
}));
/** One quick look, since most lines are people. */
const ANY_BOT = new RegExp(Object.values(AI_BOT_NAMES).join('|'), 'i');

/** The bot a user agent names, by its key; null for none on the list. */
export function matchBot(userAgent: string): string | null {
  if (!ANY_BOT.test(userAgent)) return null;
  return BOTS.find((bot) => bot.re.test(userAgent))?.key ?? null;
}

/** The page an address names, as the AI bot report keys it: no host, query or closing slash. */
export function pageOf(url: string): string {
  const [path] = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').split(/[?#]/);
  let page = path;
  try {
    page = decodeURIComponent(path);
  } catch {
    // Kept as it is written.
  }
  return page.replace(/\/+$/, '').toLowerCase() || '/';
}

/** One page, bot and status: what the download lists. */
export interface Visits {
  page: string;
  bot: string;
  type: BotType;
  status: number | null;
  hits: number;
  last: number;
  /** The error to fix, when bots of its type still get it. */
  stuck: ErrorKind | null;
}

/** A page bots of one type couldn't open. */
export interface StuckPage {
  page: string;
  type: BotType;
  kind: ErrorKind;
  /** The last one. */
  status: number;
  hits: number;
  bots: string[];
}

export interface BotRow {
  bot: string;
  type: BotType;
  pages: number;
  hits: number;
  errors: number;
}

export interface PageRow {
  page: string;
  hits: number;
  byType: Record<BotType, number>;
}

export interface BotLogReport {
  /** The file's lines. */
  lines: number;
  /** AI bot requests among them. */
  hits: number;
  /** The first and last request in the file, in milliseconds. */
  from: number;
  to: number;
  stuck: StuckPage[];
  /** Different pages among `stuck`. */
  stuckPages: number;
  bots: BotRow[];
  pages: PageRow[];
  /** What the site answered, with the codes seen; only those that happened. */
  answers: { answer: Answer; hits: number; codes: number[] }[];
  visits: Visits[];
}

export type BotLogProblem = 'empty' | 'notLog' | 'noNames' | 'compressed' | 'unreadable';

/** A file that says nothing about AI bots; the page says why. */
export class BotLogError extends Error {
  constructor(readonly problem: BotLogProblem) {
    super(problem);
  }
}

/** Lines read before a file with none in a known format is called something else. */
const GIVE_UP_AFTER = 20_000;
/** A line longer than this isn't a request. */
const MAX_LINE = 1024 * 1024;

const add = <K>(map: Map<K, number>, key: K, n: number) => map.set(key, (map.get(key) ?? 0) + n);

export function createBotLog() {
  const read = createLineReader();
  const visits = new Map<string, Omit<Visits, 'stuck'>>();
  let rest = '';
  /** Inside a line past MAX_LINE. */
  let skipping = false;
  let lines = 0;
  let dated = 0;
  let named = 0;
  let hits = 0;
  let from = Infinity;
  let to = -Infinity;

  const readLine = (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    lines += 1;
    const request = read(line);
    if (request?.at === undefined) {
      if (!dated && lines >= GIVE_UP_AFTER) throw new BotLogError('notLog');
      return;
    }
    const { at, userAgent, url, status } = request;
    dated += 1;
    from = Math.min(from, at);
    to = Math.max(to, at);
    if (userAgent === undefined) return;
    named += 1;
    const bot = matchBot(userAgent.slice(0, 512));
    if (!bot || url === undefined) return;
    hits += 1;
    const page = pageOf(url.slice(0, 2048));
    const key = `${bot} ${status} ${page}`;
    const seen = visits.get(key);
    if (seen) {
      seen.hits += 1;
      seen.last = Math.max(seen.last, at);
    } else {
      visits.set(key, { page, bot, type: AI_BOT_TYPES[bot], status, hits: 1, last: at });
    }
  };

  return {
    progress: () => ({ lines, hits }),
    /** The file's next piece; a line may go on in the one after. */
    push(piece: string) {
      const parts = (skipping ? piece : rest + piece).split('\n');
      rest = parts.pop()!;
      for (const [i, part] of parts.entries()) {
        if (skipping && i === 0) skipping = false;
        else readLine(part);
      }
      if (skipping) rest = '';
      else if (rest.length > MAX_LINE) {
        rest = '';
        skipping = true;
        lines += 1;
      }
    },
    end(): BotLogReport {
      if (!skipping) readLine(rest);
      rest = '';
      if (!lines) throw new BotLogError('empty');
      if (!dated) throw new BotLogError('notLog');
      if (!named) throw new BotLogError('noNames');
      return { lines, hits, from, to, ...summarize([...visits.values()]) };
    },
  };
}

function summarize(all: Omit<Visits, 'stuck'>[]) {
  // When bots of a type last opened a page, and when it last sent them on.
  const opened = new Map<string, number>();
  const redirected = new Map<string, number>();
  const failed = new Map<string, StuckPage & { last: number }>();
  const pages = new Map<string, PageRow>();
  const bots = new Map<string, BotRow>();
  const answers = new Map<Answer, { hits: number; codes: Set<number> }>();
  const later = (map: Map<string, number>, key: string, at: number) =>
    map.set(key, Math.max(map.get(key) ?? 0, at));

  for (const { page, bot, type, status, hits, last } of all) {
    const own = `${type} ${page}`;
    const answer = answerOf(status);
    if (answer === 'opened') later(opened, own, last);
    if (answer === 'redirected') later(redirected, own, last);

    const kind = kindOf(page, status);
    if (kind) {
      const key = `${kind} ${own}`;
      const seen = failed.get(key);
      if (!seen) {
        failed.set(key, { page, type, kind, status: status!, hits, bots: [bot], last });
      } else {
        seen.hits += hits;
        if (!seen.bots.includes(bot)) seen.bots.push(bot);
        if (last > seen.last) Object.assign(seen, { last, status });
      }
    }

    const pageRow = pages.get(page) ?? {
      page,
      hits: 0,
      byType: { user: 0, search: 0, training: 0 },
    };
    pageRow.hits += hits;
    pageRow.byType[type] += hits;
    pages.set(page, pageRow);

    const botRow = bots.get(bot) ?? { bot, type, pages: 0, hits: 0, errors: 0 };
    botRow.hits += hits;
    if (kind) botRow.errors += hits;
    bots.set(bot, botRow);

    const given = answers.get(answer) ?? { hits: 0, codes: new Set<number>() };
    given.hits += hits;
    if (status !== null) given.codes.add(status);
    answers.set(answer, given);
  }

  const pagesOfBot = new Map<string, number>();
  for (const key of new Set(all.map(({ bot, page }) => `${bot} ${page}`))) {
    add(pagesOfBot, key.slice(0, key.indexOf(' ')), 1);
  }
  for (const row of bots.values()) row.pages = pagesOfBot.get(row.bot)!;

  // A page the same type of bot opened again isn't stuck; following a redirect fixes a missing one.
  const isStuck = (kind: ErrorKind, own: string, last: number) =>
    (opened.get(own) ?? 0) <= last && (kind !== 'missing' || (redirected.get(own) ?? 0) <= last);
  const stuck = [...failed.values()]
    .filter((row) => isStuck(row.kind, `${row.type} ${row.page}`, row.last))
    .sort(
      (a, b) =>
        TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type) ||
        b.hits - a.hits ||
        a.page.localeCompare(b.page),
    )
    .map(({ page, type, kind, status, hits, bots }) => ({ page, type, kind, status, hits, bots }));
  const stuckKeys = new Set(stuck.map((row) => `${row.kind} ${row.type} ${row.page}`));

  return {
    stuck,
    stuckPages: new Set(stuck.map((row) => row.page)).size,
    bots: [...bots.values()].sort((a, b) => b.hits - a.hits),
    pages: [...pages.values()].sort((a, b) => b.hits - a.hits || a.page.localeCompare(b.page)),
    answers: ANSWERS.flatMap((answer) => {
      const given = answers.get(answer);
      return given
        ? [{ answer, hits: given.hits, codes: [...given.codes].sort((a, b) => a - b) }]
        : [];
    }),
    visits: all
      .map((visit): Visits => {
        const kind = kindOf(visit.page, visit.status);
        return {
          ...visit,
          stuck: kind && stuckKeys.has(`${kind} ${visit.type} ${visit.page}`) ? kind : null,
        };
      })
      .sort((a, b) => Number(Boolean(b.stuck)) - Number(Boolean(a.stuck)) || b.hits - a.hits),
  };
}
