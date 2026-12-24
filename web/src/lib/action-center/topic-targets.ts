import { hostOf } from './affected';

/**
 * What a topic action is about, prompt by prompt (AC maturity plan, PR 1).
 * A topic action (C04, C09, G05, G16, P05, R05) keeps its topics' prompts and
 * their pages on its payload as it opens (`promptIds`, `pages`; server
 * work-scope.js), but its drawer listed the topic names alone. This turns
 * those prompts, their answers over the last 7 days and the pages linked to
 * them into the rows the drawer shows: per topic, each prompt's days seen per
 * platform, the sites cited in the brand's place, and its pages.
 *
 * Nothing here depends on the brand's kind of site: it reads its own data
 * only, so it reads the same for a store, a B2B or B2C service or an app.
 */

/** The window the rows count: the last 7 days, today included. */
export const TARGET_WINDOW_DAYS = 7;
/** A topic's prompts shown before "+N prompts". */
export const TOPIC_PROMPTS_SHOWN = 5;
/** Prompts read for an action at most: what work-scope.js keeps (MAX_SCOPE_PROMPTS). */
export const MAX_TARGET_PROMPTS = 50;
/** Sites named per prompt as cited instead. */
const CITED_INSTEAD_MAX = 2;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One answer, as read from prompt_results. */
export interface TargetAnswerRow {
  prompt_id: string;
  platform: string;
  created_at: string;
  mention_count: number | null;
  /** Citations of the brand's own domains. */
  citation_count: number | null;
  citations: unknown;
}

export interface TargetPrompt {
  id: string;
  text: string;
  topicId: string | null;
}

export interface TargetPlatformDays {
  platform: string;
  /** Days the brand was named or cited on it, of the days it answered. */
  seen: number;
  days: number;
}

export interface TopicTargetPrompt {
  id: string;
  text: string;
  /** Each platform that answered it in the window. */
  platforms: TargetPlatformDays[];
  answers: number;
  /** Answers that named or cited the brand. */
  seen: number;
  /** Sites cited in answers that didn't cite the brand, the most often first. */
  citedInstead: string[];
  /** The brand's pages linked to it (prompt_target_urls). */
  pages: string[];
}

export interface TopicTarget {
  /** Null for prompts with no topic. */
  id: string | null;
  name: string | null;
  /** The worst seen first: where the work is. */
  prompts: TopicTargetPrompt[];
  answers: number;
  seen: number;
  /** Its prompts' pages, once each. */
  pages: string[];
}

export interface ActionTargets {
  /** The window's first and last day, YYYY-MM-DD (UTC). */
  from: string;
  to: string;
  /** Platforms that answered in the window, the busiest first. */
  platforms: string[];
  topics: TopicTarget[];
  promptCount: number;
  answers: number;
  seen: number;
  /** Pages the action names that none of its prompts is linked to. */
  otherPages: string[];
}

/** Whether the action works on topics, so its targets are its topics' prompts. */
export function isTopicTargetPayload(payload: Record<string, unknown> | null | undefined): boolean {
  return payload?.targetEntity === 'topics';
}

const uuids = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === 'string' && UUID_RE.test(v)))]
    : [];

/** The prompts the action kept as it opened (work-scope.js), MAX_TARGET_PROMPTS at most. */
export function keptPromptIds(payload: Record<string, unknown>): string[] {
  return uuids(payload.promptIds).slice(0, MAX_TARGET_PROMPTS);
}

/** Its topics, in its own order, with the names it kept for them. */
export function targetTopics(payload: Record<string, unknown>): { id: string; label: string }[] {
  const targets = Array.isArray(payload.targets) ? payload.targets : [];
  const labels = new Map<string, string>();
  for (const target of targets) {
    const row = (target ?? {}) as Record<string, unknown>;
    if (typeof row.id === 'string' && typeof row.label === 'string') labels.set(row.id, row.label);
  }
  const ids = uuids(
    Array.isArray(payload.targetIds) ? payload.targetIds : targets.map((t) => t?.id),
  );
  return ids.map((id) => ({ id, label: labels.get(id) ?? '' }));
}

/** The window's days, and the moment it starts, for a read made at `now`. */
export function targetWindow(now: Date): { from: string; to: string; since: string } {
  const day = (date: Date) => date.toISOString().slice(0, 10);
  const start = new Date(now.getTime() - (TARGET_WINDOW_DAYS - 1) * 86_400_000);
  return { from: day(start), to: day(now), since: `${day(start)}T00:00:00Z` };
}

/** A page as compared: no fragment, no trailing slash, any case. */
const pageKey = (url: string) => url.replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();

const citedUrls = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        const url = typeof item === 'string' ? item : (item as { url?: unknown } | null)?.url;
        return typeof url === 'string' ? [url] : [];
      })
    : [];

interface PromptTally {
  answers: number;
  seen: number;
  /** Per platform: the days it answered, and those it named or cited the brand. */
  days: Map<string, { days: Set<string>; seen: Set<string> }>;
  hosts: Map<string, number>;
}

/**
 * The drawer's rows: the prompts grouped by topic, the action's own topics
 * first in its order, each prompt with what its answers in the window say.
 * A prompt with no answer yet is listed with none; one no longer found
 * (deleted since) isn't, as the caller only passes the brand's prompts.
 */
export function buildActionTargets(input: {
  window: { from: string; to: string };
  prompts: TargetPrompt[];
  /** Topic names by id, for topics the action didn't name. */
  topicNames: Map<string, string>;
  /** The action's topics, in its order. */
  topics: { id: string; label: string }[];
  rows: TargetAnswerRow[];
  links: { prompt_id: string; url: string }[];
  /** Pages the payload names. */
  pages: string[];
}): ActionTargets {
  const tallies = new Map<string, PromptTally>();
  for (const prompt of input.prompts) {
    tallies.set(prompt.id, { answers: 0, seen: 0, days: new Map(), hosts: new Map() });
  }
  const platformAnswers = new Map<string, number>();
  for (const row of input.rows) {
    const tally = tallies.get(row.prompt_id);
    if (!tally || !row.platform) continue;
    const day = row.created_at.slice(0, 10);
    const seen = (row.mention_count ?? 0) > 0 || (row.citation_count ?? 0) > 0;
    tally.answers += 1;
    if (seen) tally.seen += 1;
    let cell = tally.days.get(row.platform);
    if (!cell) {
      cell = { days: new Set(), seen: new Set() };
      tally.days.set(row.platform, cell);
    }
    cell.days.add(day);
    if (seen) cell.seen.add(day);
    platformAnswers.set(row.platform, (platformAnswers.get(row.platform) ?? 0) + 1);
    // Who is cited where the brand isn't: each site once per answer.
    if ((row.citation_count ?? 0) === 0) {
      const hosts = new Set(citedUrls(row.citations).map((url) => hostOf(url) ?? ''));
      for (const host of hosts) if (host) tally.hosts.set(host, (tally.hosts.get(host) ?? 0) + 1);
    }
  }
  const platforms = [...platformAnswers.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([platform]) => platform);

  const linked = new Map<string, string[]>();
  for (const link of input.links) {
    if (typeof link.url !== 'string' || !/^https?:\/\//i.test(link.url)) continue;
    const list = linked.get(link.prompt_id) ?? [];
    if (!list.some((url) => pageKey(url) === pageKey(link.url))) list.push(link.url);
    linked.set(link.prompt_id, list);
  }

  const rowOf = (prompt: TargetPrompt): TopicTargetPrompt => {
    const tally = tallies.get(prompt.id)!;
    return {
      id: prompt.id,
      text: prompt.text,
      platforms: platforms.flatMap((platform) => {
        const cell = tally.days.get(platform);
        return cell ? [{ platform, seen: cell.seen.size, days: cell.days.size }] : [];
      }),
      answers: tally.answers,
      seen: tally.seen,
      citedInstead: [...tally.hosts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, CITED_INSTEAD_MAX)
        .map(([host]) => host),
      pages: linked.get(prompt.id) ?? [],
    };
  };
  // The least seen first, a prompt with no answers yet last; then the most answered.
  const share = (row: TopicTargetPrompt) => (row.answers === 0 ? 2 : row.seen / row.answers);
  const order = (a: TopicTargetPrompt, b: TopicTargetPrompt) =>
    share(a) - share(b) || b.answers - a.answers || a.text.localeCompare(b.text);

  const groups = new Map<string, TopicTarget>();
  const groupOf = (topicId: string | null, name: string | null) => {
    const key = topicId ?? '';
    let group = groups.get(key);
    if (!group) {
      group = { id: topicId, name, prompts: [], answers: 0, seen: 0, pages: [] };
      groups.set(key, group);
    }
    return group;
  };
  // The action's topics first, in its order, even before their prompts are placed.
  for (const topic of input.topics) {
    groupOf(topic.id, topic.label || input.topicNames.get(topic.id) || null);
  }
  for (const prompt of input.prompts) {
    const group = groupOf(
      prompt.topicId,
      prompt.topicId ? (input.topicNames.get(prompt.topicId) ?? null) : null,
    );
    const row = rowOf(prompt);
    group.prompts.push(row);
    group.answers += row.answers;
    group.seen += row.seen;
    for (const url of row.pages) {
      if (!group.pages.some((page) => pageKey(page) === pageKey(url))) group.pages.push(url);
    }
  }
  const topics = [...groups.values()].filter((group) => group.prompts.length > 0);
  for (const group of topics) group.prompts.sort(order);

  const shown = new Set(topics.flatMap((group) => group.pages.map(pageKey)));
  const otherPages: string[] = [];
  for (const url of input.pages) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue;
    const key = pageKey(url);
    if (shown.has(key)) continue;
    shown.add(key);
    otherPages.push(url);
  }

  return {
    from: input.window.from,
    to: input.window.to,
    platforms,
    topics,
    promptCount: input.prompts.length,
    answers: topics.reduce((sum, group) => sum + group.answers, 0),
    seen: topics.reduce((sum, group) => sum + group.seen, 0),
    otherPages,
  };
}
