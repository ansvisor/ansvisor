/**
 * Influencers: a brand's cited addresses folded to the people and
 * communities behind them, and what the page says about each. Pure: the
 * server action reads, this decides.
 */

import { titleNamesBrand } from '@/lib/citations/social-channels';
import { youtubeVideoId, youtubeWatchUrl } from '@/lib/citations/youtube';
import {
  channelOfKey,
  CREATOR_CHANNELS,
  creatorOf,
  type CreatorAddress,
  type CreatorChannelId,
  type CreatorKind,
} from './address';

/** One row of citation_creator_urls (00838). */
export interface CreatorUrlRow {
  id: number;
  url: string;
  title: string | null;
  answers: number;
  previous: number;
  week: number;
  week_before: number;
  ranked: number;
  models: string[];
}

/** The channel YouTube names for a video; null when it named none. */
export type VideoChannels = ReadonlyMap<string, { name: string; url: string } | null>;

export interface CreatorItem {
  url: string;
  title: string;
  answers: number;
  /** The YouTube video it shows, for its cover. */
  videoId: string | null;
}

export interface CreatorGroup {
  channel: CreatorChannelId;
  key: string;
  kind: CreatorKind;
  label: string;
  url: string;
  urlIds: number[];
  /** Most cited first. */
  items: CreatorItem[];
  models: string[];
  /** Sums over their addresses, from the daily rollups: the order, and the change. */
  answers: number;
  previous: number;
  week: number;
  weekBefore: number;
  ranked: number;
}

/** The creator behind an address, a YouTube video's read from the channels found before. */
export function creatorOfCited(url: string, videos: VideoChannels): CreatorAddress | null {
  const found = creatorOf(url);
  if (!found || found.channel !== 'youtube' || found.kind !== 'post') return found;
  const id = youtubeVideoId(url);
  const channel = id ? videos.get(id) : null;
  if (!channel) return found;
  const own = creatorOf(channel.url);
  return own && own.kind === 'person' ? { ...own, label: channel.name } : found;
}

/** An address without what varies between links to the same post. */
function itemUrl(raw: string): { key: string; url: string; videoId: string | null } {
  const videoId = youtubeVideoId(raw);
  if (videoId) return { key: videoId, url: youtubeWatchUrl(videoId), videoId };
  try {
    const url = new URL(raw);
    return {
      // A path's letters tell posts apart (Instagram's codes).
      key: `${url.hostname}${url.pathname}`.replace(/\/+$/, ''),
      url: raw,
      videoId: null,
    };
  } catch {
    return { key: raw, url: raw, videoId: null };
  }
}

/**
 * The creators behind the cited addresses, most cited first. `joined` maps an
 * account to the main account an editor joined it to.
 */
export function groupCreators(
  rows: CreatorUrlRow[],
  videos: VideoChannels,
  joined: ReadonlyMap<string, string> = new Map(),
): CreatorGroup[] {
  const groups = new Map<
    string,
    CreatorGroup & { byItem: Map<string, CreatorItem>; own: boolean }
  >();
  for (const row of rows) {
    const who = creatorOfCited(row.url, videos);
    if (!who) continue;
    const key = joined.get(who.key) ?? who.key;
    const own = key === who.key;
    let group = groups.get(key);
    if (!group) {
      group = {
        channel: who.channel,
        key,
        kind: who.kind,
        label: who.label ?? '',
        url: who.url,
        urlIds: [],
        items: [],
        models: [],
        answers: 0,
        previous: 0,
        week: 0,
        weekBefore: 0,
        ranked: 0,
        byItem: new Map(),
        own,
      };
      groups.set(key, group);
    } else if (own && (!group.own || (!group.label && who.label))) {
      // The main account's own name and address win over a joined one's.
      Object.assign(group, {
        channel: who.channel,
        kind: who.kind,
        label: who.label ?? group.label,
        url: who.url,
        own: true,
      });
    }
    group.urlIds.push(row.id);
    group.answers += Number(row.answers) || 0;
    group.previous += Number(row.previous) || 0;
    group.week += Number(row.week) || 0;
    group.weekBefore += Number(row.week_before) || 0;
    group.ranked += Number(row.ranked) || 0;
    for (const model of row.models ?? []) {
      if (!group.models.includes(model)) group.models.push(model);
    }
    const item = itemUrl(row.url);
    const seen = group.byItem.get(item.key);
    if (seen) {
      seen.answers += Number(row.answers) || 0;
      if (!seen.title && row.title) seen.title = row.title;
    } else {
      group.byItem.set(item.key, {
        url: item.url,
        title: row.title ?? '',
        answers: Number(row.answers) || 0,
        videoId: item.videoId,
      });
    }
  }
  return [...groups.values()]
    .map(({ byItem, ...rest }) => {
      const group: CreatorGroup & { own?: boolean } = rest;
      delete group.own;
      const items = [...byItem.values()].sort(
        (a, b) => b.answers - a.answers || a.url.localeCompare(b.url),
      );
      return {
        ...group,
        items,
        models: group.models.sort(),
        // A post names nobody: its title does, or its address.
        label: group.label || items[0]?.title || group.url.replace(/^https?:\/\/(www\.)?/, ''),
      };
    })
    .sort((a, b) => b.answers - a.answers || b.previous - a.previous || a.key.localeCompare(b.key));
}

/** Letters and digits only. */
const bare = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** What brands add to their name for an account. */
const ACCOUNT_WORDS =
  /^(official|resmi|hq|app|inc|global|tv|team|com|tr|turkiye|türkiye|us|uk|eu)?$/;

/** What they add, as words of their own, when a brand has several channels: "Acme Academy Training Videos". */
const CHANNEL_WORDS = new Set(
  'official resmi hq app inc global tv team com tr turkiye türkiye us uk eu akademi academy akademie academia académie accademia eğitim egitim training tutorials learn learning university üniversitesi destek support help hilfe ayuda video videos videoları videolari videolar channel kanal kanalı kanali blog news studio live webinar webinars podcast'.split(
    ' ',
  ),
);
const wordsOf = (value: string) =>
  value
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether the account is a brand's own (its name, or its name with words
 * like "official" or "Academy"): the list is for the people a brand can
 * reach out to, so its own and its rivals' accounts stay out. A name with
 * any other word ("Acme with Jane") is somebody else's.
 */
export function isBrandAccount(
  group: Pick<CreatorGroup, 'key' | 'label' | 'kind'>,
  names: string[],
): boolean {
  if (group.kind === 'post' || group.kind === 'question') return false;
  const handle = group.key
    .slice(group.key.indexOf(':') + 1)
    .replace(/^(r|u|in|company|c|user)\//, '');
  const accounts = [bare(handle), bare(group.label)];
  // A community named after a brand with a word more isn't the brand's own.
  const spelled = group.kind === 'person' ? [wordsOf(handle), wordsOf(group.label)] : [];
  return names.some((raw) => {
    const name = bare(raw);
    return (
      name.length >= 3 &&
      (accounts.some((a) => a.startsWith(name) && ACCOUNT_WORDS.test(a.slice(name.length))) ||
        spelled.some((words) => {
          const own = wordsOf(raw);
          return (
            own.every((word, i) => words[i] === word) &&
            words.slice(own.length).every((word) => CHANNEL_WORDS.has(word))
          );
        }))
    );
  });
}

/** A rival is named in their answers and the brand never, or a third as often at most. */
export function isGap(row: { named: number; topRival: number }): boolean {
  return row.topRival > 0 && (row.named === 0 || row.topRival >= row.named * 3);
}

/**
 * The change against the 30 days before, in percent; 'new' when they weren't
 * cited then. Null when the brand had no answers to be cited in then, so
 * everybody would read as new.
 */
export function creatorTrend(
  group: Pick<CreatorGroup, 'answers' | 'previous'>,
  hasHistory: boolean,
): number | 'new' | null {
  if (!hasHistory || (group.answers === 0 && group.previous === 0)) return null;
  if (group.previous === 0) return 'new';
  return Math.round(((group.answers - group.previous) / group.previous) * 100);
}

export const isRising = (trend: number | 'new' | null) =>
  trend === 'new' || (trend !== null && trend > 10);

/** Whether one of their cited titles names the brand. */
export function tellsBrand(items: CreatorItem[], names: string[]): boolean {
  return items.some((item) => item.title !== '' && titleNamesBrand(item.title, names));
}

export interface ChannelCount {
  id: CreatorChannelId;
  name: string;
  answers: number;
}

/** Platforms whose button always shows once cited, whatever their place (owner, 2027-01-01). */
const ALWAYS_OPEN = new Set<CreatorChannelId>(['facebook', 'medium', 'tiktok', 'x', 'instagram']);
const TOP_OPEN = 5;

/**
 * The platform buttons: the brand's most cited first, the top five and the
 * ones always open beside them; the rest sit behind "More", and the
 * platforms nothing cites yet are named there.
 */
export function splitChannels(
  counts: ReadonlyMap<CreatorChannelId, { answers: number; ranked: number }>,
): { open: ChannelCount[]; more: ChannelCount[]; none: string[] } {
  const ordered = CREATOR_CHANNELS.map((c) => ({
    id: c.id as CreatorChannelId,
    name: c.name as string,
    answers: counts.get(c.id)?.answers ?? 0,
    ranked: counts.get(c.id)?.ranked ?? 0,
  })).sort((a, b) => b.ranked - a.ranked);
  const cited = ordered.filter((c) => c.answers > 0);
  const show = ({ id, name, answers }: (typeof ordered)[number]) => ({ id, name, answers });
  const isOpen = (c: (typeof ordered)[number]) =>
    ALWAYS_OPEN.has(c.id) || cited.indexOf(c) < TOP_OPEN;
  return {
    open: [
      ...cited.filter(isOpen),
      ...ordered.filter((c) => c.answers === 0 && ALWAYS_OPEN.has(c.id)),
    ].map(show),
    more: cited.filter((c) => !isOpen(c)).map(show),
    none: ordered.filter((c) => c.answers === 0 && !ALWAYS_OPEN.has(c.id)).map((c) => c.name),
  };
}

/** The last Sunday on or before a day: the platforms' order changes once a week. */
export function rankDay(today: string): string {
  const day = new Date(`${today}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - day.getUTCDay());
  return day.toISOString().slice(0, 10);
}

/** A UTC day some days from another. */
export function shiftDay(day: string, by: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + by);
  return date.toISOString().slice(0, 10);
}

export const CREATOR_STAGES = ['following', 'contacted', 'replied', 'agreed', 'live'] as const;
export type CreatorStage = (typeof CREATOR_STAGES)[number];

/** Nobody in particular answers for a community or a question: two stages. */
export function stagesOf(kind: CreatorKind): readonly CreatorStage[] {
  return kind === 'person' || kind === 'post' ? CREATOR_STAGES : CREATOR_STAGES.slice(0, 2);
}

/** What kind a stored key is, for a creator nothing cites any more. */
export function kindOfKey(key: string): CreatorKind {
  const handle = key.slice(key.indexOf(':') + 1);
  if (/^question\//.test(handle)) return 'question';
  if (/^(post|video)\//.test(handle)) return 'post';
  const channel = channelOfKey(key);
  return /^(r|groups)\//.test(handle) || channel === 'telegram' || channel === 'discord'
    ? 'community'
    : 'person';
}

/** The days compared on each side of a publish day. */
export const RESULT_DAYS = 21;
/** Fewer answers than this on a side say nothing. */
export const RESULT_MIN_ANSWERS = 10;

interface PromptCount {
  id: string;
  answers: number;
  named: number;
}

/** Answers and those naming the brand on each side, over the prompts asked on both. */
export function compareSamePrompts(before: PromptCount[], after: PromptCount[]) {
  const earlier = new Set(before.map((p) => p.id));
  const both = new Set(after.filter((p) => earlier.has(p.id)).map((p) => p.id));
  const total = (list: PromptCount[]) =>
    list
      .filter((p) => both.has(p.id))
      .reduce((sum, p) => ({ answers: sum.answers + p.answers, named: sum.named + p.named }), {
        answers: 0,
        named: 0,
      });
  return { prompts: both.size, before: total(before), after: total(after) };
}
