import { hasCompetitor } from '@/lib/competitor-list';
import type { FunnelStage } from '@/lib/funnel-stages';
import type { PromptPick, TopicPromptPicks } from '@/lib/onboarding-prompt-picks';
import { TOPIC_NAME_CHARS } from '@/lib/topic-names';

/**
 * Add Brand from another brand's setup (#4239): what is copied, with the old
 * brand's name replaced by the new one's. Everything here is pure: the page
 * shows the result on its own steps, and nothing is saved before the person
 * has seen it there.
 */

/** What can be copied, in the order it is offered. */
export const SETUP_PARTS = [
  'topics',
  'competitors',
  'markets',
  'rules',
  'alerts',
  'columns',
  'prompts',
] as const;
export type SetupPart = (typeof SETUP_PARTS)[number];
export type SetupParts = Record<SetupPart, boolean>;

/** Everything but the prompts, which are the part worth a second thought. */
export const DEFAULT_SETUP_PARTS: SetupParts = {
  topics: true,
  competitors: true,
  markets: true,
  rules: true,
  alerts: true,
  columns: true,
  prompts: false,
};

/** Prompts copied at most: a larger list is saved in one request, and reviewed by a person. */
export const SETUP_COPY_PROMPTS_MAX = 1000;

export interface CopiedPrompt {
  text: string;
  /** Its topic's name; null for none. */
  topic: string | null;
  stage: FunnelStage | null;
  tags: string[];
  platforms: string[];
  models: string[];
  regions: string[];
}

/** A brand's setup, as getBrandSetup reads it: no results, content, keys or facts. */
export interface BrandSetup {
  brandId: string;
  name: string;
  /** Other names AI answers use for it: replaced too. */
  aliases: string[];
  domain: string;
  region: string;
  language: string;
  topics: string[];
  competitors: { name: string; domain: string }[];
  /** Its tracked prompts, SETUP_COPY_PROMPTS_MAX at most. */
  prompts: CopiedPrompt[];
  /** How many it tracks in all. */
  promptTotal: number;
  platforms: string[];
  models: string[];
  /** The countries its prompts track. */
  regions: string[];
  /** How many content rules it has. */
  rules: number;
  alerts: boolean;
  columns: boolean;
}

export interface BrandNames {
  name: string;
  aliases?: string[];
  domain: string;
}

const hostOf = (domain: string) =>
  domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Puts the new brand's name where the old one's stood, its other names
 * included, and the new website for the old one. Whole words only, in any
 * case ("acme's" too), so "Acmeland" stays. An alias of one or two letters is
 * left alone: it is more often another word.
 */
export function brandRenamer(from: BrandNames, to: BrandNames): (text: string) => string {
  const steps: { find: RegExp; put: string }[] = [];
  const word = (text: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`, 'giu');
  const oldHost = hostOf(from.domain);
  const newHost = hostOf(to.domain);
  if (oldHost && newHost) steps.push({ find: word(oldHost), put: newHost });
  const names = [from.name, ...(from.aliases ?? []).filter((alias) => alias.trim().length > 2)]
    .map((name) => name.trim())
    .filter((name) => name && name.toLowerCase() !== to.name.trim().toLowerCase())
    // The longest first: "Acme Coffee" before "Acme".
    .sort((a, b) => b.length - a.length);
  if (names.length > 0) {
    const either = names.map(escaped).join('|');
    steps.push({
      find: new RegExp(`(?<![\\p{L}\\p{N}])(?:${either})(?![\\p{L}\\p{N}])`, 'giu'),
      put: to.name.trim(),
    });
  }
  return (text) => steps.reduce((out, { find, put }) => out.replace(find, () => put), text);
}

/** Text with the new name, and what it was when that changed it. */
export interface Renamed {
  text: string;
  was?: string;
}
const renamed = (text: string, rename: (text: string) => string): Renamed => {
  const next = rename(text);
  return next === text ? { text } : { text: next, was: text };
};

/** The topics to offer, each once, in the old brand's order. */
export function copiedTopics(
  setup: Pick<BrandSetup, 'topics'>,
  rename: (text: string) => string,
): Renamed[] {
  const seen = new Set<string>();
  return setup.topics
    .map((name) => {
      const topic = renamed(name, rename);
      return { ...topic, text: topic.text.trim().slice(0, TOPIC_NAME_CHARS) };
    })
    .filter(({ text }) => {
      const key = text.toLowerCase();
      if (!text || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** The competitors to offer, and the one left out for being the new brand itself. */
export function copiedCompetitors(
  setup: Pick<BrandSetup, 'competitors'>,
  self: BrandNames,
): { list: { name: string; domain: string }[]; self: string | null } {
  const isSelf = (c: { name: string; domain: string }) =>
    c.name.trim().toLowerCase() === self.name.trim().toLowerCase() ||
    (c.domain !== '' && hasCompetitor([{ name: '', domain: self.domain }], c.name, c.domain));
  return {
    list: setup.competitors.filter((c) => !isSelf(c)),
    self: setup.competitors.find(isSelf)?.name ?? null,
  };
}

/**
 * The countries to track: the old brand's, with its main one swapped for the
 * new brand's, each once; the new brand's alone when it tracks none.
 */
export function copiedRegions(regions: string[], from: string, to: string): string[] {
  const mapped = [...new Set(regions.map((region) => (region === from ? to : region)))];
  return mapped.length > 0 ? mapped : [to];
}

/**
 * The setup for a pitch project, whose prompts run in one location (00677):
 * the old brand's main country alone, which becomes the new brand's own.
 */
export function inOneCountry(setup: BrandSetup): BrandSetup {
  const regions = [setup.region];
  return {
    ...setup,
    regions,
    prompts: setup.prompts.map((prompt) => ({ ...prompt, regions })),
  };
}

/**
 * The prompts step's groups: a group per picked topic, in their order, with
 * the prompts that had no topic last, under none (''). A topic left out takes
 * its prompts with it; with `topics` null (none are copied) every prompt goes
 * under none. Each prompt once, none ticked yet. `markets`: with its own
 * platforms and countries.
 */
export function copiedPromptGroups(
  setup: Pick<BrandSetup, 'prompts' | 'region'>,
  topics: string[] | null,
  rename: (text: string) => string,
  markets: { region: string } | null,
): TopicPromptPicks[] {
  const groups = new Map<string, TopicPromptPicks>(
    (topics ?? []).map((topic) => [topic.toLowerCase(), { topic, prompts: [] }]),
  );
  const none: TopicPromptPicks = { topic: '', prompts: [] };
  const seen = new Set<string>();
  for (const prompt of setup.prompts) {
    const { text, was } = renamed(prompt.text, rename);
    const key = text.trim().toLowerCase();
    const group =
      topics === null || prompt.topic === null
        ? none
        : groups.get(rename(prompt.topic).trim().slice(0, TOPIC_NAME_CHARS).toLowerCase());
    if (!key || !group || seen.has(key)) continue;
    seen.add(key);
    group.prompts.push({
      text,
      picked: false,
      copied: true,
      ...(was !== undefined && { was }),
      ...(prompt.stage && { stage: prompt.stage }),
      ...(prompt.tags.length > 0 && { tags: prompt.tags }),
      ...(markets && {
        platforms: prompt.platforms,
        models: prompt.models,
        regions: copiedRegions(prompt.regions, setup.region, markets.region),
      }),
    });
  }
  const filled = [...groups.values()].filter((group) => group.prompts.length > 0);
  return none.prompts.length > 0 ? [...filled, none] : filled;
}

/**
 * How many of the prompts, in order, the plan has room for: each takes one
 * place per country, and once one doesn't fit, those after it wait too, as
 * the save decides (promptsThatFit).
 */
export function promptsFitting(costs: readonly number[], room: number | null): number {
  if (room === null) return costs.length;
  let left = room;
  for (let i = 0; i < costs.length; i++) {
    left -= costs[i];
    if (left < 0) return i;
  }
  return costs.length;
}

/**
 * Select all where a prompt may take more than one place (its countries): a
 * topic at a time, each topic's next prompt in turn, while there's room for
 * it. The ticked ones stay; `only` keeps it to some topics.
 */
export function pickFitting(
  groups: TopicPromptPicks[],
  room: number | null,
  costOf: (pick: PromptPick) => number,
  only: (group: TopicPromptPicks, index: number) => boolean = () => true,
): TopicPromptPicks[] {
  let left =
    room === null
      ? Infinity
      : room -
        groups
          .flatMap((group) => group.prompts)
          .filter((p) => p.picked)
          .reduce((sum, p) => sum + costOf(p), 0);
  const ticked = groups.map((group) => group.prompts.map((p) => p.picked));
  const longest = Math.max(0, ...groups.map((group) => group.prompts.length));
  for (let rank = 0; rank < longest; rank++) {
    groups.forEach((group, i) => {
      const pick = group.prompts[rank];
      if (!pick || ticked[i][rank] || !only(group, i)) return;
      const cost = costOf(pick);
      if (cost > left) return;
      ticked[i][rank] = true;
      left -= cost;
    });
  }
  return groups.map((group, i) => ({
    ...group,
    prompts: group.prompts.map((p, rank) => ({ ...p, picked: ticked[i][rank] })),
  }));
}
