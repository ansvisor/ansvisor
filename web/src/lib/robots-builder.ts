/**
 * The AI crawler robots.txt builder (Site Audit, #3479): which AI bots a
 * robots.txt lets in, and the file with the AI bots' groups rewritten as
 * chosen. Everything runs in the browser, on text the user pastes; nothing is
 * fetched.
 *
 * - The bots are the AI bot list's (ai-bot-names.ts, a copy of
 *   server/src/lib/ai-bots.json), by their user-agent tokens, and
 *   Google-Extended, a robots.txt token with no crawler of its own that the
 *   audit reports too (server signals/trust.js REPORTED_BOTS).
 * - robots.txt is read as the audit reads it (trust.js robotsGroups):
 *   consecutive user-agent lines share a group, comments are skipped, and an
 *   agent is matched by its name in lower case, up to a version.
 * - Only the AI bots' groups change. A group that names only AI bots is
 *   dropped (with the comments inside it); a group that also names other
 *   crawlers keeps them and its rules, and loses only its AI bots' lines.
 *   The comment lines right above a dropped group go too. Every other line
 *   stays where it was, and the AI bots' groups are written at the end.
 */

import { AI_BOT_NAMES, AI_BOT_TYPES, type BotType } from '@/lib/ai-bot-names';

export interface RobotsBot {
  key: string;
  /** The user-agent token robots.txt names it by. */
  token: string;
  type: BotType;
}

/** A robots.txt-only token: no crawler of its own, so it isn't on the bot list. */
const ROBOTS_ONLY_BOTS: RobotsBot[] = [
  { key: 'google-extended', token: 'Google-Extended', type: 'training' },
];

/** Every bot the builder lets in or keeps out, in the list's order. */
export const ROBOTS_BOTS: RobotsBot[] = [
  ...Object.keys(AI_BOT_NAMES).map((key) => ({
    key,
    token: AI_BOT_NAMES[key],
    type: AI_BOT_TYPES[key],
  })),
  ...ROBOTS_ONLY_BOTS,
];

/** The comment the generated groups start with; an earlier copy is replaced. */
export const ROBOTS_BUILDER_MARKER = '# AI crawlers (Ansvisor robots.txt builder)';

export type BotAccessChoice = 'allowed' | 'blocked';

type LineKind = 'agent' | 'rule' | 'global' | 'comment';

interface RobotsLine {
  text: string;
  kind: LineKind;
  /** The group an agent or rule line belongs to. */
  group: number | null;
  /** An agent line's agent, as crawlers match it. */
  agent?: string;
}

interface RobotsGroup {
  agents: string[];
  /** Its rules, as "Field: value", comments taken off. */
  rules: string[];
  first: number;
  last: number;
}

export interface ParsedRobots {
  lines: RobotsLine[];
  groups: RobotsGroup[];
}

/** Fields that aren't a group's: they apply to the whole file. */
const GLOBAL_FIELDS = new Set(['sitemap', 'host']);

const FIELD_NAMES: Record<string, string> = {
  allow: 'Allow',
  disallow: 'Disallow',
  'crawl-delay': 'Crawl-delay',
};

/** An agent as crawlers match it: lower case, up to a version ("GPTBot/1.1" → "gptbot"). */
function agentOf(value: string): string {
  const agent = value.trim().toLowerCase();
  return agent.match(/^[a-z_-]+/)?.[0] ?? agent;
}

const BOT_BY_AGENT = new Map(ROBOTS_BOTS.map((b) => [b.token.toLowerCase(), b]));

/** The builder's bot an agent names, if any. */
function botOf(agent: string): RobotsBot | undefined {
  return BOT_BY_AGENT.get(agent);
}

/** A comment line, not a blank one. */
function isComment(line: RobotsLine): boolean {
  return line.kind === 'comment' && line.text.trim() !== '';
}

/** robots.txt as lines and groups. */
export function parseRobots(text: string): ParsedRobots {
  const lines: RobotsLine[] = [];
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let agentLine = false;
  const rawLines = String(text ?? '')
    .replace(/^﻿/, '')
    .split(/\r?\n/);
  for (const raw of rawLines) {
    const line = raw.replace(/#.*/, '').trim();
    const at = line.indexOf(':');
    if (!line || at < 0) {
      lines.push({ text: raw, kind: 'comment', group: null });
      continue;
    }
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    const index = lines.length;
    if (field === 'user-agent') {
      if (!current || !agentLine) {
        current = { agents: [], rules: [], first: index, last: index };
        groups.push(current);
      }
      const agent = agentOf(value);
      current.agents.push(agent);
      current.last = index;
      lines.push({ text: raw, kind: 'agent', group: groups.length - 1, agent });
      agentLine = true;
    } else if (GLOBAL_FIELDS.has(field) || !current) {
      // A sitemap, or a rule before any user-agent line (crawlers ignore it).
      lines.push({ text: raw, kind: 'global', group: null });
    } else {
      current.rules.push(`${FIELD_NAMES[field] ?? line.slice(0, at).trim()}: ${value}`);
      current.last = index;
      lines.push({ text: raw, kind: 'rule', group: groups.length - 1 });
      agentLine = false;
    }
  }
  return { lines, groups };
}

/** Whether rules keep a crawler out of the whole site ("Allow: /" wins a tie). */
function blocksAll(rules: string[]): boolean {
  return rules.includes('Disallow: /') && !rules.includes('Allow: /');
}

/** The rules of the groups naming an agent. */
function rulesFor(parsed: ParsedRobots, agent: string): string[] | null {
  const own = parsed.groups.filter((g) => g.agents.includes(agent));
  return own.length > 0 ? own.flatMap((g) => g.rules) : null;
}

/**
 * Whether robots.txt lets each bot in, as crawlers read it: the bot's own
 * groups when it has any, else the `*` groups.
 */
export function robotsAccess(text: string): Record<string, BotAccessChoice> {
  const parsed = parseRobots(text);
  const star = rulesFor(parsed, '*') ?? [];
  return Object.fromEntries(
    ROBOTS_BOTS.map((b) => {
      const rules = rulesFor(parsed, b.token.toLowerCase()) ?? star;
      return [b.key, blocksAll(rules) ? 'blocked' : 'allowed'];
    }),
  );
}

/** One AI bot the audit reported (signal ai-bot-access `bots`). */
interface AuditBot {
  key: string;
  robots: 'allowed' | 'blocked';
}

/** What the audit saw for the bots it reports: the builder's starting point. */
export function auditAccess(bots: AuditBot[]): Record<string, BotAccessChoice> {
  const known = new Set(ROBOTS_BOTS.map((b) => b.key));
  return Object.fromEntries(bots.filter((b) => known.has(b.key)).map((b) => [b.key, b.robots]));
}

/**
 * The rules a bot gets: "Disallow: /" when kept out. Let in, it keeps its
 * own rules unless they kept it out of the whole site, else it gets the `*`
 * group's unless they keep everything out, else "Allow: /".
 */
function rulesOf(
  parsed: ParsedRobots,
  bot: RobotsBot,
  choice: BotAccessChoice,
  star: string[],
): string[] {
  if (choice === 'blocked') return ['Disallow: /'];
  const own = rulesFor(parsed, bot.token.toLowerCase());
  if (own && own.length > 0 && !blocksAll(own)) return [...new Set(own)];
  if (star.length > 0 && !blocksAll(star)) return [...new Set(star)];
  return ['Allow: /'];
}

/**
 * The robots.txt to paste: `existing` (the site's file, or empty) with its AI
 * bots' groups replaced by one group per set of rules, each bot let in or
 * kept out as `choices` says (a bot not in it is let in).
 */
export function buildRobots(existing: string, choices: Record<string, BotAccessChoice>): string {
  const parsed = parseRobots(existing);
  const star = rulesFor(parsed, '*') ?? [];

  // Groups that name only AI bots go, with the comments in and right above them.
  const dropped = new Set(
    parsed.groups.flatMap((g, i) => (g.agents.every((a) => botOf(a)) ? [i] : [])),
  );
  // A dropped group's span: from the comment lines right above it, its heading.
  const spans = [...dropped].map((i) => {
    let first = parsed.groups[i].first;
    while (first > 0 && isComment(parsed.lines[first - 1])) first -= 1;
    return { first, last: parsed.groups[i].last };
  });
  const inDroppedSpan = (index: number) =>
    spans.some(({ first, last }) => first <= index && index <= last);

  const kept: string[] = [];
  parsed.lines.forEach((line, index) => {
    if (line.text.trim() === ROBOTS_BUILDER_MARKER) return;
    if (line.group !== null && dropped.has(line.group)) return;
    if (line.kind === 'agent' && line.agent && botOf(line.agent)) return;
    if (line.kind === 'comment' && inDroppedSpan(index)) return;
    kept.push(line.text.replace(/\s+$/, ''));
  });
  // No runs of blank lines, none at the start or end.
  const body = kept
    .filter((text, i) => text !== '' || (i > 0 && kept[i - 1] !== ''))
    .join('\n')
    .trim();

  // One group per set of rules, in the bots' order.
  const sets = new Map<string, { tokens: string[]; rules: string[] }>();
  for (const bot of ROBOTS_BOTS) {
    const rules = rulesOf(parsed, bot, choices[bot.key] ?? 'allowed', star);
    const id = rules.join('\n');
    const set = sets.get(id) ?? { tokens: [], rules };
    set.tokens.push(bot.token);
    sets.set(id, set);
  }
  const section = [
    ROBOTS_BUILDER_MARKER,
    [...sets.values()]
      .map(({ tokens, rules }) => [...tokens.map((t) => `User-agent: ${t}`), ...rules].join('\n'))
      .join('\n\n'),
  ].join('\n');

  return `${body ? `${body}\n\n` : ''}${section}\n`;
}
