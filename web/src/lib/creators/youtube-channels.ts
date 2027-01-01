import { after } from 'next/server';
import { z } from 'zod';
import { youtubeVideoId, youtubeWatchUrl } from '@/lib/citations/youtube';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { creatorOf } from './address';
import type { VideoChannels } from './group';

/**
 * Influencers: which channel a cited YouTube video is on. A watch address
 * doesn't say, so YouTube's public oEmbed answer is asked once per video,
 * free and without a key, and kept in youtube_video_channels (00838), which
 * every brand shares. Only the video's public id is sent: nothing about the
 * brand, its prompts or its people.
 *
 * Bounded: a page waits for a few seconds' worth at most, then the rest are
 * asked after the answer is sent, so the next visit has them.
 */

/** Videos asked while the page waits, and how long it waits for them. */
const FIRST_BATCH = 24;
const WAIT_MS = 3_000;
/** Videos asked after the page is sent, per visit. */
const LATER_BATCH = 150;
const PARALLEL = 6;
const TIMEOUT_MS = 2_500;
/** A video YouTube named no channel for (private, removed) is asked again after this. */
const RETRY_DAYS = 30;
const READ_CHUNK = 200;

const answer = z.object({
  author_name: z.string().trim().min(1).max(200),
  author_url: z.string().max(500),
});

type Found = { name: string; url: string } | null;

/** One video's channel; null when YouTube says it has none to show, undefined when it can't be told now. */
export async function askYoutube(videoId: string): Promise<Found | undefined> {
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('format', 'json');
  url.searchParams.set('url', youtubeWatchUrl(videoId));
  try {
    const res = await fetch(url, {
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Private, removed or not embeddable.
    if ([400, 401, 403, 404].includes(res.status)) return null;
    if (!res.ok) return undefined;
    const read = answer.safeParse(await res.json());
    if (!read.success) return null;
    const channel = creatorOf(read.data.author_url);
    return channel?.channel === 'youtube' && channel.kind === 'person'
      ? { name: read.data.author_name, url: channel.url }
      : null;
  } catch {
    return undefined;
  }
}

/** Asks for these videos, a few at a time, until the deadline; saves and returns what it learns. */
async function resolve(ids: string[], until: number): Promise<Map<string, Found>> {
  const found = new Map<string, Found>();
  const queue = [...ids];
  let failed = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      // YouTube out of reach or saying slow down: the rest wait for another visit.
      while (queue.length > 0 && Date.now() < until && failed < PARALLEL) {
        const id = queue.shift()!;
        const channel = await askYoutube(id);
        if (channel === undefined) failed += 1;
        else found.set(id, channel);
      }
    }),
  );
  if (found.size > 0) {
    const { error } = await supabaseAdmin.from('youtube_video_channels').upsert(
      [...found].map(([video_id, channel]) => ({
        video_id,
        channel_name: channel?.name ?? null,
        channel_url: channel?.url ?? null,
        checked_at: new Date().toISOString(),
      })),
      { onConflict: 'video_id' },
    );
    if (error) console.error('[creators] saving video channels failed:', error.message);
  }
  return found;
}

export interface FoundChannels {
  videos: VideoChannels;
  /** Videos whose channel isn't known yet: each still stands as a post of its own. */
  waiting: number;
}

/**
 * The channels of the videos these addresses show. `urls` are a brand's
 * stored citations, most cited first, already read under its access check.
 */
export async function videoChannels(
  urls: string[],
  { ask }: { ask: boolean },
): Promise<FoundChannels> {
  const ids = [...new Set(urls.map(youtubeVideoId).filter((id): id is string => id !== null))];
  const known = new Map<string, Found>();
  if (ids.length === 0) return { videos: known, waiting: 0 };
  const fresh = Date.now() - RETRY_DAYS * 86_400_000;
  const settled = new Set<string>();
  const chunks = Array.from({ length: Math.ceil(ids.length / READ_CHUNK) }, (_, i) =>
    ids.slice(i * READ_CHUNK, (i + 1) * READ_CHUNK),
  );
  const reads = await Promise.all(
    chunks.map((chunk) =>
      supabaseAdmin
        .from('youtube_video_channels')
        .select('video_id, channel_name, channel_url, checked_at')
        .in('video_id', chunk),
    ),
  );
  for (const { data, error } of reads) {
    // Without the table (an older database) the videos show under their own titles.
    if (error) return { videos: known, waiting: 0 };
    for (const row of data ?? []) {
      const channel =
        row.channel_name && row.channel_url
          ? { name: row.channel_name as string, url: row.channel_url as string }
          : null;
      known.set(row.video_id, channel);
      if (channel || Date.parse(row.checked_at) > fresh) settled.add(row.video_id);
    }
  }
  const missing = ids.filter((id) => !settled.has(id));
  if (!ask || missing.length === 0) return { videos: known, waiting: missing.length };
  const now = await resolve(missing.slice(0, FIRST_BATCH), Date.now() + WAIT_MS);
  for (const [id, channel] of now) known.set(id, channel);
  const left = missing.filter((id) => !now.has(id));
  const later = left.slice(0, LATER_BATCH);
  if (later.length > 0) after(() => resolve(later, Date.now() + 45_000).then(() => undefined));
  return { videos: known, waiting: left.length };
}
