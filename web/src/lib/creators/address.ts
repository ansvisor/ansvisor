/**
 * Influencers: which person or community a cited address belongs to, read
 * from the address alone. No call to any of these sites and no model: an
 * address that names nobody (an Instagram reel, a YouTube video before its
 * channel is known) is a post of its own, never a guess.
 *
 * A new platform is one entry in CREATOR_CHANNELS.
 */

import { youtubeChannel, youtubeVideoId, youtubeWatchUrl } from '@/lib/citations/youtube';

/**
 * - person: a channel, writer, page or profile.
 * - community: a place many people write in (r/…, a Facebook group).
 * - question: one question many people answer (Quora, Ekşi Sözlük).
 * - post: a post whose address doesn't say who wrote it.
 */
export type CreatorKind = 'person' | 'community' | 'question' | 'post';

export interface CreatorAddress {
  channel: CreatorChannelId;
  /** The same for every address of theirs: `medium:@name`. */
  key: string;
  kind: CreatorKind;
  /** As shown: `@name`, `r/name`. Null for a post or a question: its title names it. */
  label: string | null;
  /** Their own page; for a post, the post. */
  url: string;
}

type Found = Omit<CreatorAddress, 'channel' | 'key'> & { handle: string };

interface ChannelDef {
  id: string;
  name: string;
  /** Subdomains count. */
  domains: readonly string[];
  who: (url: URL, host: string, segments: string[]) => Found | null;
}

const person = (handle: string, label: string, url: string): Found => ({
  handle,
  kind: 'person',
  label,
  url,
});
const community = (handle: string, label: string, url: string): Found => ({
  handle,
  kind: 'community',
  label,
  url,
});
/** A post of its own, by its path; the query is kept only where it names the post. */
const post = (url: URL, segments: string[], kind: 'post' | 'question' = 'post'): Found => ({
  handle: `${kind}/${segments.join('/')}`,
  kind,
  label: null,
  url: `${url.origin}${url.pathname}`,
});

const at = (segment: string | undefined) =>
  segment && /^@[^@\s]+$/.test(segment) ? segment.toLowerCase() : null;

const reserved = (words: string) => new Set(words.split(' '));
const FACEBOOK_PATHS = reserved(
  'watch events marketplace share sharer story.php permalink.php photo photo.php photos video.php reel reels login help hashtag public pages people policies business ads gaming groups profile.php plugins stories l.php media privacy legal search fb-answers',
);
const X_PATHS = reserved('i search hashtag home explore intent share login settings about tos');
const INSTAGRAM_PATHS = reserved(
  'p reel reels tv explore stories accounts about legal direct developer web popular',
);
const MEDIUM_PATHS = reserved('p tag tags search m about policy membership me topics plans');
const PINTEREST_PATHS = reserved('pin ideas search explore today business _ topics videos');
const GITHUB_PATHS = reserved(
  'topics features about pricing collections explore marketplace search sponsors settings orgs apps enterprise security trending resources solutions login customer-stories readme events site',
);
const DEV_PATHS = reserved('t search about tags top latest enter pod videos contact faq privacy');
const TWITCH_PATHS = reserved('directory videos p search downloads jobs');
const TELEGRAM_PATHS = reserved('s share joinchat addstickers proxy');

/** In the order shown when two are cited as often. */
export const CREATOR_CHANNELS = [
  {
    id: 'youtube',
    name: 'YouTube',
    domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    who: (url) => {
      const channel = youtubeChannel(url.href);
      if (channel) return person(channel, channel, `https://www.youtube.com/${channel}`);
      const id = youtubeVideoId(url.href);
      if (!id) return null;
      return {
        handle: `video/${id}`,
        kind: 'post',
        label: null,
        url: youtubeWatchUrl(id),
      };
    },
  },
  {
    id: 'reddit',
    name: 'Reddit',
    domains: ['reddit.com', 'redd.it'],
    who: (url, host, s) => {
      if (host === 'redd.it') return s[0] ? post(url, [s[0].toLowerCase()]) : null;
      const name = s[1]?.toLowerCase();
      if (s[0]?.toLowerCase() === 'r' && name) {
        return community(`r/${name}`, `r/${s[1]}`, `https://www.reddit.com/r/${name}/`);
      }
      if ((s[0] === 'user' || s[0] === 'u') && name) {
        return person(`u/${name}`, `u/${s[1]}`, `https://www.reddit.com/user/${name}/`);
      }
      return s[0] === 'comments' && s[1] ? post(url, [s[1].toLowerCase()]) : null;
    },
  },
  {
    id: 'instagram',
    name: 'Instagram',
    domains: ['instagram.com', 'instagr.am'],
    who: (url, _host, s) => {
      if (!s[0]) return null;
      if (!INSTAGRAM_PATHS.has(s[0])) {
        const name = s[0].toLowerCase();
        return person(`@${name}`, `@${name}`, `https://www.instagram.com/${name}/`);
      }
      // Codes are case-sensitive; /reel/ and /reels/ are one post.
      return ['p', 'reel', 'reels', 'tv'].includes(s[0]) && s[1] && s[1] !== 'audio'
        ? post(url, [s[1]])
        : null;
    },
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    domains: ['linkedin.com'],
    who: (url, _host, s) => {
      if ((s[0] === 'in' || s[0] === 'company' || s[0] === 'school') && s[1]) {
        const name = s[1].toLowerCase();
        return person(`${s[0]}/${name}`, name, `https://www.linkedin.com/${s[0]}/${name}/`);
      }
      // /posts/<who>_<words>-activity-<id>: who is a person or a company, the
      // address doesn't say which, so the link is the post's.
      const who = s[0] === 'posts' ? s[1]?.split('_') : null;
      if (who && who.length > 1 && who[0]) {
        const name = who[0].toLowerCase();
        return person(`in/${name}`, name, `${url.origin}${url.pathname}`);
      }
      return (s[0] === 'pulse' || s[0] === 'posts' || s[0] === 'feed') && s[1]
        ? post(url, s)
        : null;
    },
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    domains: ['tiktok.com'],
    who: (url, host, s) => {
      const name = at(s[0]);
      if (name) return person(name, name, `https://www.tiktok.com/${name}`);
      if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') return s[0] ? post(url, s) : null;
      return s[0] === 't' && s[1] ? post(url, s) : null;
    },
  },
  {
    id: 'facebook',
    name: 'Facebook',
    domains: ['facebook.com', 'fb.com', 'fb.watch'],
    who: (url, host, s) => {
      if (host === 'fb.watch') return s[0] ? post(url, s) : null;
      if (s[0] === 'groups' && s[1]) {
        const name = s[1].toLowerCase();
        return community(`groups/${name}`, s[1], `https://www.facebook.com/groups/${name}/`);
      }
      const id = url.searchParams.get('id');
      if (s[0] === 'profile.php' && id && /^\d+$/.test(id)) {
        return person(id, id, `https://www.facebook.com/profile.php?id=${id}`);
      }
      // /people/<name>/<id> and /p/<name>-<id>: pages without a short name.
      if ((s[0] === 'people' || s[0] === 'p') && s[1]) {
        const name = s[1].replace(/-\d+$/, '');
        const key = (s[1].match(/-(\d+)$/)?.[1] ?? s[2] ?? s[1]).toLowerCase();
        return person(key, name.replace(/-/g, ' '), `${url.origin}${url.pathname}`);
      }
      if (s[0] && !FACEBOOK_PATHS.has(s[0].toLowerCase())) {
        const name = s[0].toLowerCase();
        return person(name, s[0], `https://www.facebook.com/${name}`);
      }
      const video =
        url.searchParams.get('v') ??
        url.searchParams.get('story_fbid') ??
        url.searchParams.get('fbid');
      if (video && /^[\w.]+$/.test(video)) {
        return {
          handle: `post/${video}`,
          kind: 'post',
          label: null,
          url: `${url.origin}${url.pathname}${url.search}`,
        };
      }
      return ['reel', 'share', 'photo', 'watch'].includes(s[0] ?? '') && s[1] ? post(url, s) : null;
    },
  },
  {
    id: 'x',
    name: 'X',
    domains: ['x.com', 'twitter.com'],
    who: (_url, _host, s) => {
      if (!s[0] || X_PATHS.has(s[0].toLowerCase())) return null;
      const name = s[0].toLowerCase();
      return person(`@${name}`, `@${name}`, `https://x.com/${name}`);
    },
  },
  {
    id: 'medium',
    name: 'Medium',
    domains: ['medium.com'],
    who: (url, host, s) => {
      const name = at(s[0]);
      if (name) return person(name, name, `https://medium.com/${name}`);
      // <who>.medium.com is a writer's own address.
      if (host !== 'medium.com' && host !== 'link.medium.com') {
        const who = host.slice(0, -'.medium.com'.length);
        return person(`@${who}`, `@${who}`, `https://${who}.medium.com`);
      }
      if (s[0] === 'p' && s[1]) return post(url, s);
      // medium.com/<publication>/<story>.
      if (s[0] && s[1] && !MEDIUM_PATHS.has(s[0].toLowerCase())) {
        const pub = s[0].toLowerCase();
        return person(pub, pub, `https://medium.com/${pub}`);
      }
      return null;
    },
  },
  {
    id: 'substack',
    name: 'Substack',
    domains: ['substack.com'],
    who: (_url, host, s) => {
      if (host !== 'substack.com' && host !== 'open.substack.com') {
        const who = host.slice(0, -'.substack.com'.length);
        return person(who, who, `https://${who}.substack.com`);
      }
      // open.substack.com/pub/<who>/p/<story>.
      if (s[0] === 'pub' && s[1]) {
        const who = s[1].toLowerCase();
        return person(who, who, `https://${who}.substack.com`);
      }
      const name = at(s[0]);
      return name ? person(name, name, `https://substack.com/${name}`) : null;
    },
  },
  {
    id: 'quora',
    name: 'Quora',
    domains: ['quora.com'],
    who: (url, host, s) => {
      if (s[0] === 'profile' && s[1]) {
        return person(
          `profile/${s[1].toLowerCase()}`,
          s[1].replace(/-/g, ' '),
          `https://www.quora.com/profile/${s[1]}`,
        );
      }
      if (!s[0] || ['topic', 'search', 'spaces', 'about', 'contact', 'q'].includes(s[0])) {
        return null;
      }
      // /<question>/answer/<who> answers the same question; each language is its own host.
      return {
        ...post(url, [...(host === 'quora.com' ? [] : [host]), s[0].toLowerCase()], 'question'),
        url: `${url.origin}/${s[0]}`,
      };
    },
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    domains: [
      'pinterest.com',
      'pinterest.co.uk',
      'pinterest.de',
      'pinterest.fr',
      'pinterest.es',
      'pinterest.it',
      'pinterest.ca',
      'pinterest.com.au',
      'pinterest.com.mx',
      'pin.it',
    ],
    who: (url, host, s) => {
      if (host === 'pin.it') return s[0] ? post(url, s) : null;
      if (s[0] === 'pin' && s[1]) return post(url, [s[1]]);
      if (!s[0] || PINTEREST_PATHS.has(s[0])) return null;
      const name = s[0].toLowerCase();
      return person(name, name, `https://www.pinterest.com/${name}/`);
    },
  },
  {
    id: 'threads',
    name: 'Threads',
    domains: ['threads.net', 'threads.com'],
    who: (_url, _host, s) => {
      const name = at(s[0]);
      return name ? person(name, name, `https://www.threads.com/${name}`) : null;
    },
  },
  {
    id: 'bluesky',
    name: 'Bluesky',
    domains: ['bsky.app'],
    who: (_url, _host, s) => {
      if (s[0] !== 'profile' || !s[1]) return null;
      const name = s[1].toLowerCase();
      return person(name, `@${name}`, `https://bsky.app/profile/${name}`);
    },
  },
  {
    id: 'twitch',
    name: 'Twitch',
    domains: ['twitch.tv'],
    who: (_url, _host, s) => {
      if (!s[0] || TWITCH_PATHS.has(s[0])) return null;
      const name = s[0].toLowerCase();
      return person(name, name, `https://www.twitch.tv/${name}`);
    },
  },
  {
    id: 'telegram',
    name: 'Telegram',
    domains: ['t.me', 'telegram.me'],
    who: (_url, _host, s) => {
      // t.me/s/<name> is a channel's web view.
      const raw = s[0] === 's' ? s[1] : s[0];
      if (!raw || TELEGRAM_PATHS.has(raw) || raw.startsWith('+')) return null;
      const name = raw.toLowerCase();
      return community(name, `@${name}`, `https://t.me/${name}`);
    },
  },
  {
    id: 'discord',
    name: 'Discord',
    domains: ['discord.gg', 'discord.com'],
    who: (_url, host, s) => {
      const code = host === 'discord.gg' ? s[0] : s[0] === 'invite' ? s[1] : null;
      return code ? community(code, code, `https://discord.gg/${code}`) : null;
    },
  },
  {
    id: 'spotify',
    name: 'Spotify',
    domains: ['open.spotify.com'],
    who: (url, _host, s) => {
      // /intl-tr/show/<id>: the language comes first on some addresses.
      const rest = s[0]?.startsWith('intl-') ? s.slice(1) : s;
      return (rest[0] === 'show' || rest[0] === 'episode') && rest[1] ? post(url, rest) : null;
    },
  },
  {
    id: 'github',
    name: 'GitHub',
    domains: ['github.com'],
    who: (_url, host, s) => {
      if (host !== 'github.com' || !s[0] || GITHUB_PATHS.has(s[0].toLowerCase())) return null;
      const name = s[0].toLowerCase();
      return person(name, s[0], `https://github.com/${name}`);
    },
  },
  {
    id: 'dev',
    name: 'DEV',
    domains: ['dev.to'],
    who: (_url, _host, s) => {
      if (!s[0] || DEV_PATHS.has(s[0])) return null;
      const name = s[0].toLowerCase();
      return person(name, `@${name}`, `https://dev.to/${name}`);
    },
  },
  {
    id: 'producthunt',
    name: 'Product Hunt',
    domains: ['producthunt.com'],
    who: (url, _host, s) => {
      const name = at(s[0]);
      if (name) return person(name, name, `https://www.producthunt.com/${name}`);
      return (s[0] === 'posts' || s[0] === 'products') && s[1] ? post(url, s.slice(0, 2)) : null;
    },
  },
  {
    id: 'eksisozluk',
    name: 'Ekşi Sözlük',
    domains: ['eksisozluk.com', 'eksisozluk111.com', 'eksisozluk1923.com'],
    who: (url, _host, s) => {
      if (s[0] === 'biri' && s[1]) {
        const name = s[1].toLowerCase();
        return person(name, name.replace(/-/g, ' '), `https://eksisozluk.com/biri/${name}`);
      }
      if (s[0] === 'entry' && s[1]) return post(url, s);
      return s[0] && /--\d+$/.test(s[0]) ? post(url, [s[0]], 'question') : null;
    },
  },
] as const satisfies readonly ChannelDef[];

export type CreatorChannelId = (typeof CREATOR_CHANNELS)[number]['id'];

export const CREATOR_DOMAINS: string[] = CREATOR_CHANNELS.flatMap((c) => [...c.domains]);

const BY_ID = new Map<string, ChannelDef>(CREATOR_CHANNELS.map((c) => [c.id, c]));

export function isCreatorChannel(id: string): id is CreatorChannelId {
  return BY_ID.has(id);
}

export function creatorChannelName(id: string): string {
  return BY_ID.get(id)?.name ?? id;
}

export function creatorChannelDomains(id: string): string[] {
  return [...(BY_ID.get(id)?.domains ?? [])];
}

/** The channel an address is on, whoever it belongs to. */
export function channelOfUrl(raw: string): CreatorChannelId | null {
  try {
    return channelOfHost(new URL(raw.trim()).hostname)?.id ?? null;
  } catch {
    return null;
  }
}

const channelOfHost = (hostname: string) => {
  const host = hostname.toLowerCase();
  return CREATOR_CHANNELS.find((c) => c.domains.some((d) => host === d || host.endsWith(`.${d}`)));
};

/** The longest handle a key keeps (00838 stores 300 characters with the channel). */
const HANDLE_MAX = 250;

/** Who a cited address belongs to; null off these sites, and for a page that names no one. */
export function creatorOf(raw: string): CreatorAddress | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const def = channelOfHost(host);
  if (!def) return null;
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
  const found = (def as ChannelDef).who(url, host, segments);
  if (!found || found.handle.length > HANDLE_MAX || found.url.length > 2048) return null;
  const { handle, ...rest } = found;
  return { channel: def.id, key: `${def.id}:${handle}`, ...rest };
}

/** The channel part of a stored key, or null when it isn't one of ours. */
export function channelOfKey(key: string): CreatorChannelId | null {
  const id = key.slice(0, key.indexOf(':'));
  return isCreatorChannel(id) ? id : null;
}
