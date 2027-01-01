/**
 * Influencers on the server: whose a cited address is, as the web's
 * lib/creators/address.ts tells it, for the people and communities a brand
 * can follow. Only the key (`medium:@name`); the name and the link are kept
 * with the follow (brand_creators, 00838). A post or a question that names
 * nobody has no key here: nothing new comes from it.
 *
 * web/src/lib/creators/server-address.test.ts holds the two together.
 */

const at = (segment) => (segment && /^@[^@\s]+$/.test(segment) ? segment.toLowerCase() : null);
const low = (segment) => (segment ? segment.toLowerCase() : null);
const words = (list) => new Set(list.split(' '));
/** The first segment, unless it is one of the site's own pages. */
const named = (segment, own) => (segment && !own.has(segment) ? low(segment) : null);

const FACEBOOK = words(
  'watch events marketplace share sharer story.php permalink.php photo photo.php photos video.php reel reels login help hashtag public pages people policies business ads gaming groups profile.php plugins stories l.php media privacy legal search fb-answers',
);
const X = words('i search hashtag home explore intent share login settings about tos');
const INSTAGRAM = words(
  'p reel reels tv explore stories accounts about legal direct developer web popular',
);
const MEDIUM = words('p tag tags search m about policy membership me topics plans');
const PINTEREST = words('pin ideas search explore today business _ topics videos');
const GITHUB = words(
  'topics features about pricing collections explore marketplace search sponsors settings orgs apps enterprise security trending resources solutions login customer-stories readme events site',
);
const DEV = words('t search about tags top latest enter pod videos contact faq privacy');
const TWITCH = words('directory videos p search downloads jobs');
const TELEGRAM = words('s share joinchat addstickers proxy');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_PATHS = new Set(['shorts', 'embed', 'live', 'v', 'e']);

/** Each site: its domains (subdomains count) and who an address on it names. */
const CHANNELS = {
  youtube: {
    domains: ['youtube.com', 'youtu.be', 'youtube-nocookie.com'],
    who: (_url, host, s) => {
      if (host === 'youtu.be') return null;
      if (s[0]?.startsWith('@') && s[0].length > 1) return low(s[0]);
      return ['channel', 'c', 'user'].includes(s[0]) && s[1] ? `${s[0]}/${s[1]}` : null;
    },
  },
  reddit: {
    domains: ['reddit.com', 'redd.it'],
    who: (_url, host, s) => {
      if (host === 'redd.it' || !s[1]) return null;
      if (low(s[0]) === 'r') return `r/${low(s[1])}`;
      return s[0] === 'user' || s[0] === 'u' ? `u/${low(s[1])}` : null;
    },
  },
  instagram: {
    domains: ['instagram.com', 'instagr.am'],
    who: (_url, _host, s) => (named(s[0], INSTAGRAM) ? `@${low(s[0])}` : null),
  },
  linkedin: {
    domains: ['linkedin.com'],
    who: (_url, _host, s) => {
      if (['in', 'company', 'school'].includes(s[0]) && s[1]) return `${s[0]}/${low(s[1])}`;
      const who = s[0] === 'posts' ? s[1]?.split('_') : null;
      return who && who.length > 1 && who[0] ? `in/${low(who[0])}` : null;
    },
  },
  tiktok: { domains: ['tiktok.com'], who: (_url, _host, s) => at(s[0]) },
  facebook: {
    domains: ['facebook.com', 'fb.com', 'fb.watch'],
    who: (url, host, s) => {
      if (host === 'fb.watch') return null;
      if (s[0] === 'groups' && s[1]) return `groups/${low(s[1])}`;
      const id = url.searchParams.get('id');
      if (s[0] === 'profile.php' && id && /^\d+$/.test(id)) return id;
      if ((s[0] === 'people' || s[0] === 'p') && s[1]) {
        return low(s[1].match(/-(\d+)$/)?.[1] ?? s[2] ?? s[1]);
      }
      return s[0] && !FACEBOOK.has(low(s[0])) ? low(s[0]) : null;
    },
  },
  x: {
    domains: ['x.com', 'twitter.com'],
    who: (_url, _host, s) => (s[0] && !X.has(low(s[0])) ? `@${low(s[0])}` : null),
  },
  medium: {
    domains: ['medium.com'],
    who: (_url, host, s) => {
      const name = at(s[0]);
      if (name) return name;
      if (host !== 'medium.com' && host !== 'link.medium.com') {
        return `@${host.slice(0, -'.medium.com'.length)}`;
      }
      return s[0] && s[1] && !MEDIUM.has(low(s[0])) ? low(s[0]) : null;
    },
  },
  substack: {
    domains: ['substack.com'],
    who: (_url, host, s) => {
      if (host !== 'substack.com' && host !== 'open.substack.com') {
        return host.slice(0, -'.substack.com'.length);
      }
      return s[0] === 'pub' && s[1] ? low(s[1]) : at(s[0]);
    },
  },
  quora: {
    domains: ['quora.com'],
    who: (_url, _host, s) => (s[0] === 'profile' && s[1] ? `profile/${low(s[1])}` : null),
  },
  pinterest: {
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
    who: (_url, host, s) => (host === 'pin.it' ? null : named(s[0], PINTEREST)),
  },
  threads: { domains: ['threads.net', 'threads.com'], who: (_url, _host, s) => at(s[0]) },
  bluesky: {
    domains: ['bsky.app'],
    who: (_url, _host, s) => (s[0] === 'profile' ? low(s[1]) : null),
  },
  twitch: { domains: ['twitch.tv'], who: (_url, _host, s) => named(s[0], TWITCH) },
  telegram: {
    domains: ['t.me', 'telegram.me'],
    who: (_url, _host, s) => {
      const raw = s[0] === 's' ? s[1] : s[0];
      return raw?.startsWith('+') ? null : named(raw, TELEGRAM);
    },
  },
  discord: {
    domains: ['discord.gg', 'discord.com'],
    who: (_url, host, s) => (host === 'discord.gg' ? s[0] : s[0] === 'invite' ? s[1] : null),
  },
  github: {
    domains: ['github.com'],
    who: (_url, host, s) =>
      host === 'github.com' && s[0] && !GITHUB.has(low(s[0])) ? low(s[0]) : null,
  },
  dev: { domains: ['dev.to'], who: (_url, _host, s) => named(s[0], DEV) },
  producthunt: { domains: ['producthunt.com'], who: (_url, _host, s) => at(s[0]) },
  eksisozluk: {
    domains: ['eksisozluk.com', 'eksisozluk111.com', 'eksisozluk1923.com'],
    who: (_url, _host, s) => (s[0] === 'biri' ? low(s[1]) : null),
  },
};

const HANDLE_MAX = 250;

/** The address, its host without www or the phone site's prefix, and its path; null for no web page. */
function parse(raw) {
  try {
    const url = new URL(String(raw).trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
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
    return { url, host, segments };
  } catch {
    return null;
  }
}

/** The person or community an address names, `channel:handle`; null when it names none. */
export function creatorKey(raw) {
  const read = parse(raw);
  if (!read) return null;
  const found = Object.entries(CHANNELS).find(([, { domains }]) =>
    domains.some((d) => read.host === d || read.host.endsWith(`.${d}`)),
  );
  const handle = found?.[1].who(read.url, read.host, read.segments);
  return handle && handle.length <= HANDLE_MAX ? `${found[0]}:${handle}` : null;
}

/** The sites the keys' accounts are on. */
export function creatorDomains(keys) {
  const channels = new Set(keys.map((key) => key.slice(0, key.indexOf(':'))));
  return [...channels].flatMap((id) => CHANNELS[id]?.domains ?? []);
}

/** The YouTube video an address shows, or null. */
export function youtubeVideoId(raw) {
  const read = parse(raw);
  if (!read) return null;
  const { url, host, segments: s } = read;
  const youtube = CHANNELS.youtube.domains.some((d) => host === d || host.endsWith(`.${d}`));
  if (!youtube) return null;
  const id =
    host === 'youtu.be'
      ? s[0]
      : s[0] === 'watch'
        ? url.searchParams.get('v')
        : VIDEO_PATHS.has(s[0])
          ? s[1]
          : null;
  return id && VIDEO_ID.test(id) ? id : null;
}
