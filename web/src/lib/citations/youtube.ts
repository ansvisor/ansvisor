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
