/**
 * Citations › YouTube (#3535): the YouTube addresses AI answers cite, folded
 * to the video they show. Read only from the addresses already stored: no
 * call to YouTube, and nothing a model decides.
 *
 * A video is reached by several addresses (`watch?v=`, `youtu.be/`,
 * `shorts/`, `embed/`, `live/`); its 11-character id is its identity, as the
 * `v` parameter is for watch pages (#557, normalize.ts). Channel, playlist
 * and search pages carry no video: they are listed as pages, with their
 * channel when the address names one.
 */

/** The hosts citation_urls stores YouTube under (lowercased, without `www.`). */
export const YOUTUBE_DOMAINS = [
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
] as const;

const YOUTUBE_HOSTS = new Set<string>(YOUTUBE_DOMAINS);

/** A video id: 11 characters of the URL-safe base64 alphabet. */
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Path prefixes whose next segment is the video id. */
const ID_PATHS = new Set(['shorts', 'embed', 'live', 'v', 'e']);

function parse(raw: string): { host: string; url: URL } | null {
  try {
    const url = new URL(raw.trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return YOUTUBE_HOSTS.has(host) ? { host, url } : null;
  } catch {
    return null;
  }
}

/** Whether the address is on a YouTube host. */
export function isYoutubeUrl(raw: string): boolean {
  return parse(raw) !== null;
}

/** The id of the video the address shows, or null for a channel, playlist or other page. */
export function youtubeVideoId(raw: string): string | null {
  const parsed = parse(raw);
  if (!parsed) return null;
  const { host, url } = parsed;
  const segments = url.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (host === 'youtu.be') {
    id = segments[0] ?? null;
  } else if (segments[0] === 'watch') {
    id = url.searchParams.get('v');
  } else if (segments[0] && ID_PATHS.has(segments[0])) {
    id = segments[1] ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
}

/**
 * The channel an address names: `@handle` (lowercased, as YouTube matches
 * handles), or `channel/UC…`, `c/name` or `user/name` as written. Null when
 * it names none (a watch page does not).
 */
export function youtubeChannel(raw: string): string | null {
  const parsed = parse(raw);
  if (!parsed || parsed.host === 'youtu.be') return null;
  const segments = parsed.url.pathname.split('/').filter(Boolean);
  const first = segments[0];
  if (!first) return null;
  let decoded = first;
  try {
    decoded = decodeURIComponent(first);
  } catch {
    // Kept as written.
  }
  if (decoded.startsWith('@') && decoded.length > 1) return decoded.toLowerCase();
  if ((first === 'channel' || first === 'c' || first === 'user') && segments[1]) {
    return `${first}/${segments[1]}`;
  }
  return null;
}

/** The address a video is shown under. */
export function youtubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

/** One cited URL, as citations_urls returns it. */
export interface YoutubeUrlInput {
  url: string;
  title: string | null;
  totalCitations: number;
  resultsCiting: number;
  models: string[];
}

export interface YoutubeVideo {
  videoId: string;
  /** Its watch address. */
  url: string;
  /** The stored title of its most-cited address; empty when none was stored. */
  title: string;
  citations: number;
  /**
   * Answers citing it, summed over its addresses: an answer that cites two
   * of them counts twice, which is rare.
   */
  answers: number;
  models: string[];
  /** The stored addresses folded into it. */
  urls: string[];
  /** Cited as a Short (a `shorts/` address). */
  isShort: boolean;
}

export interface YoutubePage {
  url: string;
  title: string;
  /** The channel the address names, if any. */
  channel: string | null;
  citations: number;
  answers: number;
  models: string[];
}

export interface YoutubeGroups {
  videos: YoutubeVideo[];
  pages: YoutubePage[];
}

const byCitations =
  <T extends { citations: number; answers: number }>(key: (row: T) => string) =>
  (a: T, b: T) =>
    b.citations - a.citations || b.answers - a.answers || key(a).localeCompare(key(b));

/**
 * The cited YouTube addresses, folded to their videos, most cited first.
 * Addresses off YouTube are left out; YouTube addresses without a video are
 * pages.
 */
export function groupYoutubeUrls(rows: YoutubeUrlInput[]): YoutubeGroups {
  const videos = new Map<string, YoutubeVideo>();
  // Per video: the citations of the address its title came from, and its platforms.
  const titleWeight = new Map<string, number>();
  const modelSets = new Map<string, Set<string>>();
  const pages: YoutubePage[] = [];

  for (const row of rows) {
    if (!isYoutubeUrl(row.url)) continue;
    const citations = Number(row.totalCitations) || 0;
    const answers = Number(row.resultsCiting) || 0;
    const id = youtubeVideoId(row.url);
    if (!id) {
      pages.push({
        url: row.url,
        title: row.title ?? '',
        channel: youtubeChannel(row.url),
        citations,
        answers,
        models: [...row.models].sort(),
      });
      continue;
    }
    let video = videos.get(id);
    if (!video) {
      video = {
        videoId: id,
        url: youtubeWatchUrl(id),
        title: '',
        citations: 0,
        answers: 0,
        models: [],
        urls: [],
        isShort: false,
      };
      videos.set(id, video);
      modelSets.set(id, new Set());
    }
    video.citations += citations;
    video.answers += answers;
    video.urls.push(row.url);
    for (const model of row.models) modelSets.get(id)!.add(model);
    if (row.title && citations > (titleWeight.get(id) ?? -1)) {
      video.title = row.title;
      titleWeight.set(id, citations);
    }
    if (parse(row.url)?.url.pathname.split('/').filter(Boolean)[0] === 'shorts') {
      video.isShort = true;
    }
  }

  const list = [...videos.values()].map((video) => ({
    ...video,
    models: [...modelSets.get(video.videoId)!].sort(),
  }));
  return {
    videos: list.sort(byCitations((v) => v.videoId)),
    pages: pages.sort(byCitations((p) => p.url)),
  };
}

// ─── The brand's own videos (#3535, 00696) ────────────────────────────────────

/** A handle as brand_youtube_channels keeps it: `@` and 3–30 characters, no `/`, `?`, `#` or space. */
const HANDLE = /^@[^/?#\s]{3,30}$/u;

/**
 * The channel handle a person typed, as stored: `@name`, lowercased. Takes
 * `@name`, `name`, or a channel address (`https://www.youtube.com/@name/videos`).
 * Null when it isn't a handle (a `channel/UC…` address names no handle).
 */
export function normalizeYoutubeHandle(input: string): string | null {
  let value = input.trim();
  if (!value) return null;
  if (/^(https?:\/\/|www\.|m\.)?([a-z]+\.)?youtube\.com\//i.test(value)) {
    const channel = youtubeChannel(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!channel?.startsWith('@')) return null;
    value = channel;
  }
  if (!value.startsWith('@')) value = `@${value}`;
  value = value.toLowerCase();
  return HANDLE.test(value) ? value : null;
}

/** Letters and digits only, lowercased: how a channel's name is compared with a handle. */
function channelKey(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The channel name a watch address carries in its `ab_channel` parameter
 * (YouTube adds it to shared links), as written. Null when it has none.
 */
export function youtubeAddressChannel(raw: string): string | null {
  const parsed = parse(raw);
  if (!parsed) return null;
  const name = parsed.url.searchParams.get('ab_channel')?.trim();
  return name ? name : null;
}

/** The most channels a brand keeps. */
export const YOUTUBE_CHANNELS_MAX = 10;

/** The brand's marks, as the tab reads them. */
export interface YoutubeOwnMarks {
  /** The brand's channel handles, `@name`; a brand may run several. */
  handles: string[];
  /** The videos marked as ours, by id. */
  videoIds: string[];
}

/** Why a video is ours: marked by hand, or its address names one of our channels. */
export type YoutubeOwnReason = 'marked' | 'channel';

/**
 * Whether a cited video is the brand's: marked by hand, or one of its stored
 * addresses names one of the brand's channels (`ab_channel`, compared on
 * letters and digits, so `ab_channel=Acme Studio` is `@acmestudio`). A watch address
 * without that parameter can't tell its channel: such a video is ours only
 * when marked.
 */
export function youtubeVideoOwnReason(
  video: Pick<YoutubeVideo, 'videoId' | 'urls'>,
  marks: YoutubeOwnMarks,
): YoutubeOwnReason | null {
  if (marks.videoIds.includes(video.videoId)) return 'marked';
  const keys = new Set(marks.handles.map(channelKey).filter(Boolean));
  if (keys.size === 0) return null;
  for (const url of video.urls) {
    const name = youtubeAddressChannel(url);
    if (name && keys.has(channelKey(name))) return 'channel';
  }
  return null;
}

/** Whether a cited channel, playlist or other page is on one of the brand's channels (`youtube.com/@name/…`). */
export function isOwnYoutubePage(page: Pick<YoutubePage, 'channel'>, handles: string[]): boolean {
  return !!page.channel && handles.includes(page.channel);
}

export interface OwnedYoutubeVideo extends YoutubeVideo {
  /** Why it is the brand's, or null for another channel's video. */
  own: YoutubeOwnReason | null;
}

export interface OwnedYoutubePage extends YoutubePage {
  /** On one of the brand's channels. */
  own: boolean;
}

/** The tab's segment: every video, the brand's own, or the others. */
export type YoutubeSide = 'all' | 'ours' | 'others';

/** The cited videos and pages, each told as the brand's or not. No marks: none is. */
export function markOwnYoutube(
  groups: YoutubeGroups,
  marks: YoutubeOwnMarks | null,
): { videos: OwnedYoutubeVideo[]; pages: OwnedYoutubePage[] } {
  const none: YoutubeOwnMarks = { handles: [], videoIds: [] };
  const used = marks ?? none;
  return {
    videos: groups.videos.map((video) => ({ ...video, own: youtubeVideoOwnReason(video, used) })),
    pages: groups.pages.map((page) => ({ ...page, own: isOwnYoutubePage(page, used.handles) })),
  };
}

/** The rows of one side: ours, the others, or all. */
export function youtubeSide<T extends { own: unknown }>(rows: T[], side: YoutubeSide): T[] {
  if (side === 'all') return rows;
  return rows.filter((row) => (side === 'ours' ? !!row.own : !row.own));
}

/** Videos and citations on each side, for "our videos vs other videos". */
export function youtubeSideTotals(videos: OwnedYoutubeVideo[]): {
  ours: { videos: number; citations: number };
  others: { videos: number; citations: number };
} {
  const totals = { ours: { videos: 0, citations: 0 }, others: { videos: 0, citations: 0 } };
  for (const video of videos) {
    const side = video.own ? totals.ours : totals.others;
    side.videos += 1;
    side.citations += video.citations;
  }
  return totals;
}
