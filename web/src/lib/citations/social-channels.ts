/**
 * Citations › Social (#3647): the social and community channels AI answers
 * cite, and how a cited address maps to its channel and to the post it shows.
 * Read only from the addresses already stored: no call to any of these sites,
 * and nothing a model decides.
 *
 * A new channel is one entry in SOCIAL_CHANNELS: its domains (subdomains
 * count, so `old.reddit.com` is Reddit), the short-link hosts whose target
 * can't be known without opening the link, and a `post` function that names
 * the post an address shows. Every other forum or social site the classifier
 * knows is "Other communities".
 */

import { YOUTUBE_DOMAINS, youtubeChannel, youtubeVideoId } from '@/lib/citations/youtube';

/** What an address shows on its channel. */
export type SocialAddress =
  /** A post (thread, video, article); the key is the same for every address of it. */
  | { kind: 'post'; key: string; community: string | null }
  /** A profile, company, community or other page without a post. */
  | { kind: 'page'; label: string | null; community: string | null }
  /** A short link: its target can't be known without opening it. */
  | { kind: 'short' };

interface ChannelDef {
  id: string;
  name: string;
  /** Hosts the channel's addresses are on, lowercased, without `www.`; subdomains count. */
  domains: readonly string[];
  /** Short-link hosts among them (or their subdomains). */
  shortHosts?: readonly string[];
  /** What an address on the channel shows, from its host and path. */
  post: (url: URL, host: string, segments: string[]) => SocialAddress;
}

const page = (label: string | null = null, community: string | null = null): SocialAddress => ({
  kind: 'page',
  label,
  community,
});
const post = (key: string, community: string | null = null): SocialAddress => ({
  kind: 'post',
  key,
  community,
});

/** A Reddit community's name, as a `/r/<name>` address writes it, lowercased. */
function subreddit(segments: string[]): string | null {
  return segments[0]?.toLowerCase() === 'r' && segments[1] ? segments[1].toLowerCase() : null;
}

/**
 * The social and community channels, in the order the issue names them.
 * YouTube's addresses are read by the YouTube tab's own functions.
 */
export const SOCIAL_CHANNELS = [
  {
    id: 'reddit',
    name: 'Reddit',
    domains: ['reddit.com', 'redd.it'],
    post: (_url, host, s) => {
      const community = subreddit(s);
      // redd.it/<id> is a post's own short address: the id is the post.
      if (host === 'redd.it') return s[0] ? post(s[0].toLowerCase()) : page();
      const rest = community ? s.slice(2) : s;
      if ((rest[0] === 'comments' || rest[0] === 'gallery') && rest[1]) {
        return post(rest[1].toLowerCase(), community);
      }
      // r/<name>/s/<code>: the app's share link, whose post can't be known.
      if (community && rest[0] === 's' && rest[1]) return { kind: 'short' };
      if (community) return page(`r/${community}`, community);
      if ((s[0] === 'user' || s[0] === 'u') && s[1]) return page(`u/${s[1]}`);
      return page();
    },
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    domains: ['linkedin.com', 'lnkd.in'],
    shortHosts: ['lnkd.in'],
    post: (_url, _host, s) => {
      // A post's address names its activity: /posts/<who>_<words>-activity-<id>-<code>
      // and /feed/update/urn:li:activity:<id> are one post.
      const activity = s.join('/').match(/activity[-:](\d{6,})/);
      if (activity) return post(`activity:${activity[1]}`);
      if ((s[0] === 'posts' || s[0] === 'pulse') && s[1]) return post(`${s[0]}:${s[1]}`);
      if (['in', 'company', 'school', 'showcase'].includes(s[0] ?? '') && s[1]) {
        return page(`${s[0]}/${s[1]}`);
      }
      return page();
    },
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    domains: ['tiktok.com'],
    shortHosts: ['vm.tiktok.com', 'vt.tiktok.com'],
    post: (_url, _host, s) => {
      if (s[0] === 't' && s[1]) return { kind: 'short' };
      if (s[0]?.startsWith('@') && (s[1] === 'video' || s[1] === 'photo') && s[2]) {
        return post(s[2]);
      }
      if (s[0]?.startsWith('@')) return page(s[0].toLowerCase());
      return page();
    },
  },
  {
    id: 'instagram',
    name: 'Instagram',
    domains: ['instagram.com', 'instagr.am'],
    post: (_url, _host, s) => {
      // An optional profile before /p/: instagram.com/<who>/p/<code>.
      const at = s.findIndex((seg) => ['p', 'reel', 'reels', 'tv'].includes(seg));
      // Codes are case-sensitive.
      if (at >= 0 && s[at + 1]) return post(s[at + 1]);
      if (s[0] && !['explore', 'stories', 'accounts'].includes(s[0])) {
        return page(s[0].toLowerCase());
      }
      return page();
    },
  },
  {
    id: 'quora',
    name: 'Quora',
    domains: ['quora.com', 'qr.ae'],
    shortHosts: ['qr.ae'],
    post: (_url, _host, s) => {
      if (!s[0]) return page();
      if (['profile', 'topic', 'q', 'search', 'spaces'].includes(s[0])) {
        return page(s[1] ? `${s[0]}/${s[1]}` : s[0]);
      }
      // /<question>/answer/<who> is an answer to the question: one row.
      return post(s[0].toLowerCase());
    },
  },
  {
    id: 'medium',
    name: 'Medium',
    domains: ['medium.com'],
    shortHosts: ['link.medium.com'],
    post: (_url, _host, s) => {
      if (s[0] === 'p' && s[1]) return post(s[1].toLowerCase());
      // A story's address ends in its id: /<who>/<words>-<id>.
      const id = s.at(-1)?.match(/-([0-9a-f]{10,12})$/i);
      if (id) return post(id[1].toLowerCase());
      if (s[0]?.startsWith('@')) return page(s[0].toLowerCase());
      return page();
    },
  },
  {
    id: 'x',
    name: 'X',
    domains: ['x.com', 'twitter.com', 't.co'],
    shortHosts: ['t.co'],
    post: (_url, _host, s) => {
      const at = s.indexOf('status');
      if (at >= 0 && /^\d+$/.test(s[at + 1] ?? '')) return post(s[at + 1]);
      if (s[0] && !['i', 'search', 'hashtag', 'home', 'explore'].includes(s[0])) {
        return page(`@${s[0].toLowerCase()}`);
      }
      return page();
    },
  },
  {
    id: 'facebook',
    name: 'Facebook',
    domains: ['facebook.com', 'fb.com', 'fb.watch'],
    shortHosts: ['fb.watch'],
    post: (url, _host, s) => {
      const story = url.searchParams.get('story_fbid') ?? url.searchParams.get('fbid');
      if (story) return post(story);
      const video = s[0] === 'watch' ? url.searchParams.get('v') : null;
      if (video) return post(video);
      if (s[0] === 'share') return { kind: 'short' };
      const at = s.findIndex((seg) =>
        ['posts', 'videos', 'reel', 'permalink', 'photos'].includes(seg),
      );
      const id = at >= 0 ? s.slice(at + 1).find((seg) => /^[\w.]*\d[\w.]*$/.test(seg)) : null;
      if (id) return post(id);
      if (s[0] === 'groups' && s[1]) return page(`groups/${s[1]}`);
      if (s[0] && !['watch', 'events', 'marketplace'].includes(s[0])) {
        return page(s[0].toLowerCase());
      }
      return page();
    },
  },
  {
    id: 'youtube',
    name: 'YouTube',
    domains: YOUTUBE_DOMAINS,
    post: (url) => {
      const id = youtubeVideoId(url.href);
      return id ? post(id) : page(youtubeChannel(url.href));
    },
  },
] as const satisfies readonly ChannelDef[];

/** A named channel's id. */
export type NamedChannelId = (typeof SOCIAL_CHANNELS)[number]['id'];
/** A channel's id: a named channel, or every other forum and social site. */
export type SocialChannelId = NamedChannelId | 'other';

export const OTHER_CHANNEL = 'other' as const;

/** Every channel id, in display order, "Other communities" last. */
export const SOCIAL_CHANNEL_IDS: readonly SocialChannelId[] = [
  ...SOCIAL_CHANNELS.map((c) => c.id),
  OTHER_CHANNEL,
];

const BY_ID = new Map<string, ChannelDef>(SOCIAL_CHANNELS.map((c) => [c.id, c]));

const matches = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

function hostOf(raw: string): { host: string; url: URL } | null {
  try {
    const url = new URL(raw.trim());
    return { host: url.hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, ''), url };
  } catch {
    return null;
  }
}

/** The named channel a domain (or host) is on, or null. */
export function channelOfDomain(domain: string): NamedChannelId | null {
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, '');
  if (!host) return null;
  for (const channel of SOCIAL_CHANNELS) {
    if (channel.domains.some((d) => matches(host, d))) return channel.id;
  }
  return null;
}

/** The display name of a channel; "Other communities" is the caller's copy. */
export function channelName(id: SocialChannelId): string | null {
  return BY_ID.get(id)?.name ?? null;
}

/**
 * What an address shows on its channel: a post (with the key every address
 * of the post shares), a page, or a short link. Null when the address isn't
 * on the channel. On "Other communities" every address is its own post.
 */
export function socialAddress(raw: string, channel: SocialChannelId): SocialAddress | null {
  const parsed = hostOf(raw);
  if (!parsed) return null;
  const { host, url } = parsed;
  if (channel === OTHER_CHANNEL) {
    return post(`${host}${url.pathname.replace(/\/+$/, '')}`.toLowerCase());
  }
  const def = BY_ID.get(channel);
  if (!def || !def.domains.some((d) => matches(host, d))) return null;
  if (def.shortHosts?.some((d) => matches(host, d))) return { kind: 'short' };
  return def.post(url, host, url.pathname.split('/').filter(Boolean));
}

/** The Reddit community an address names (`/r/<name>`), lowercased, or null. */
export function redditCommunity(raw: string): string | null {
  const parsed = hostOf(raw);
  if (!parsed || !matches(parsed.host, 'reddit.com')) return null;
  return subreddit(parsed.url.pathname.split('/').filter(Boolean));
}

/** One cited URL, as citations_urls returns it. */
export interface SocialUrlInput {
  url: string;
  domain: string;
  title: string | null;
  totalCitations: number;
  resultsCiting: number;
  models: string[];
}

export interface SocialPost {
  channel: SocialChannelId;
  key: string;
  /** Its most-cited address. */
  url: string;
  /** The stored title of its most-cited titled address; empty when none was stored. */
  title: string;
  /** The Reddit community it's in, when an address names one. */
  community: string | null;
  citations: number;
  /** Answers citing it, summed over its addresses (an answer citing two counts twice; rare). */
  answers: number;
  models: string[];
  /** The stored addresses folded into it. */
  urls: string[];
  /** A short link, listed on its own. */
  isShort: boolean;
}

export interface SocialPage {
  channel: SocialChannelId;
  url: string;
  title: string;
  /** The profile, company or community it shows, when the address names one. */
  label: string | null;
  citations: number;
  answers: number;
  models: string[];
}

export interface SocialGroups {
  posts: SocialPost[];
  pages: SocialPage[];
}

const byCitations = <T extends { citations: number; answers: number; url: string }>(a: T, b: T) =>
  b.citations - a.citations || b.answers - a.answers || a.url.localeCompare(b.url);

/**
 * The cited addresses, folded to their posts per channel, most cited first.
 * `channelOf` says which channel a domain is on (the page decides "Other
 * communities" from the classifier); addresses on no channel are left out.
 */
export function groupSocialUrls(
  rows: SocialUrlInput[],
  channelOf: (domain: string) => SocialChannelId | null,
): SocialGroups {
  const posts = new Map<string, SocialPost>();
  const weights = new Map<string, number>();
  const models = new Map<string, Set<string>>();
  const pages: SocialPage[] = [];

  for (const row of rows) {
    const channel = channelOf(row.domain);
    if (!channel) continue;
    const address = socialAddress(row.url, channel);
    if (!address) continue;
    const citations = Number(row.totalCitations) || 0;
    const answers = Number(row.resultsCiting) || 0;
    if (address.kind === 'page') {
      pages.push({
        channel,
        url: row.url,
        title: row.title ?? '',
        label: address.label,
        citations,
        answers,
        models: [...row.models].sort(),
      });
      continue;
    }
    const id = address.kind === 'post' ? `${channel}:${address.key}` : `${channel}:${row.url}`;
    let entry = posts.get(id);
    if (!entry) {
      entry = {
        channel,
        key: address.kind === 'post' ? address.key : row.url,
        url: row.url,
        title: '',
        community: null,
        citations: 0,
        answers: 0,
        models: [],
        urls: [],
        isShort: address.kind === 'short',
      };
      posts.set(id, entry);
      models.set(id, new Set());
      weights.set(id, -1);
    }
    if (citations > (weights.get(`url:${id}`) ?? -1)) {
      entry.url = row.url;
      weights.set(`url:${id}`, citations);
    }
    entry.citations += citations;
    entry.answers += answers;
    entry.urls.push(row.url);
    if (address.kind === 'post' && address.community) entry.community = address.community;
    for (const model of row.models) models.get(id)!.add(model);
    if (row.title && citations > weights.get(id)!) {
      entry.title = row.title;
      weights.set(id, citations);
    }
  }

  return {
    posts: [...posts.entries()]
      .map(([id, entry]) => ({ ...entry, models: [...models.get(id)!].sort() }))
      .sort(byCitations),
    pages: pages.sort(byCitations),
  };
}

/** A Reddit community's citations, from its posts and pages. */
export interface RedditCommunityRow {
  name: string;
  citations: number;
  answers: number;
  /** Its posts, most cited first. */
  posts: SocialPost[];
}

/**
 * Reddit's posts and community pages grouped by the community they're in,
 * most cited first. Posts reached only by a short address (redd.it) name no
 * community: they're grouped under null, listed last.
 */
export function groupRedditCommunities(
  posts: SocialPost[],
  pages: SocialPage[],
): { communities: RedditCommunityRow[]; unknown: RedditCommunityRow | null } {
  const byName = new Map<string | null, RedditCommunityRow>();
  const row = (name: string | null) => {
    let entry = byName.get(name);
    if (!entry) {
      entry = { name: name ?? '', citations: 0, answers: 0, posts: [] };
      byName.set(name, entry);
    }
    return entry;
  };
  for (const p of posts) {
    if (p.channel !== 'reddit') continue;
    const entry = row(p.community);
    entry.citations += p.citations;
    entry.answers += p.answers;
    entry.posts.push(p);
  }
  for (const p of pages) {
    if (p.channel !== 'reddit') continue;
    const community = redditCommunity(p.url);
    if (!community) continue;
    const entry = row(community);
    entry.citations += p.citations;
    entry.answers += p.answers;
  }
  const unknown = byName.get(null) ?? null;
  byName.delete(null);
  return {
    communities: [...byName.values()].sort(
      (a, b) => b.citations - a.citations || b.answers - a.answers || a.name.localeCompare(b.name),
    ),
    unknown,
  };
}

/** Whether a stored title names the brand (its name or one of its aliases), whole words only. */
export function titleNamesBrand(title: string, names: string[]): boolean {
  const text = ` ${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  return names.some((raw) => {
    const name = raw
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
    return name.length >= 2 && text.includes(` ${name} `);
  });
}

/** A cited domain, as the Citations overview lists it. */
export interface SocialDomainInput {
  domain: string;
  /** The classifier's category: forum and social sites off the named channels are "Other communities". */
  category: string;
  totalCitations: number;
  resultsCiting: number;
  models: string[];
}

/** A channel's figures over the range, from the domains the overview already read. */
export interface SocialChannelSummary {
  id: SocialChannelId;
  citations: number;
  /** Answers citing it, summed over its domains (an answer citing two counts twice; rare). */
  answers: number;
  models: string[];
  /** Its cited domains, as stored. */
  domains: string[];
}

/** The channel a cited domain is on: a named channel, "Other communities", or none. */
export function channelOfCitedDomain(domain: string, category: string): SocialChannelId | null {
  return (
    channelOfDomain(domain) ??
    (category === 'forum' || category === 'social' ? OTHER_CHANNEL : null)
  );
}

/**
 * Every channel's figures from the overview's domain rows, in display order
 * (most cited first, "Other communities" last); channels with no citation
 * are left out.
 */
export function socialChannelSummaries(rows: SocialDomainInput[]): SocialChannelSummary[] {
  const byId = new Map<SocialChannelId, SocialChannelSummary & { modelSet: Set<string> }>();
  for (const row of rows) {
    const id = channelOfCitedDomain(row.domain, row.category);
    if (!id || !(row.totalCitations > 0)) continue;
    let entry = byId.get(id);
    if (!entry) {
      entry = { id, citations: 0, answers: 0, models: [], domains: [], modelSet: new Set() };
      byId.set(id, entry);
    }
    entry.citations += row.totalCitations;
    entry.answers += row.resultsCiting;
    entry.domains.push(row.domain);
    for (const model of row.models) entry.modelSet.add(model);
  }
  return [...byId.values()]
    .map(({ modelSet, ...entry }) => ({ ...entry, models: [...modelSet].sort() }))
    .sort(
      (a, b) =>
        Number(a.id === OTHER_CHANNEL) - Number(b.id === OTHER_CHANNEL) ||
        b.citations - a.citations ||
        SOCIAL_CHANNEL_IDS.indexOf(a.id) - SOCIAL_CHANNEL_IDS.indexOf(b.id),
    );
}

/** A trend's change against the days before it, in percent; null when there were none before. */
export function trendChange(last: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((last - previous) / previous) * 100);
}
