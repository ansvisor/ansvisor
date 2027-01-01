import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { creatorKey } from './address.js';

/**
 * Which channel a cited YouTube video is on, as the Influencers page finds
 * it (web lib/creators/youtube-channels.ts): from youtube_video_channels
 * (00838), and YouTube's public oEmbed answer for a video nobody asked about
 * yet. Free, without a key, and only the video's public id is sent.
 */

const ASK_MAX = 60;
const PARALLEL = 4;
const TIMEOUT_MS = 2_500;
const DEADLINE_MS = 30_000;
const RETRY_MS = 30 * 24 * 60 * 60 * 1000;
const READ_CHUNK = 200;

/** The channel YouTube names; null when it names none, undefined when it can't be told now. */
async function ask(videoId) {
  const url = new URL('https://www.youtube.com/oembed');
  url.searchParams.set('format', 'json');
  url.searchParams.set('url', `https://www.youtube.com/watch?v=${videoId}`);
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if ([400, 401, 403, 404].includes(res.status)) return null;
    if (!res.ok) return undefined;
    const { author_name: name, author_url: link } = (await res.json()) ?? {};
    if (typeof name !== 'string' || !name.trim() || name.length > 200) return null;
    const key = typeof link === 'string' && link.length <= 500 ? creatorKey(link) : null;
    if (!key?.startsWith('youtube:')) return null;
    return { name: name.trim(), url: `https://www.youtube.com/${key.slice('youtube:'.length)}` };
  } catch {
    return undefined;
  }
}

/**
 * @param {string[]} ids the videos, the most cited first
 * @returns {Promise<Map<string, string>>} video id → its channel's key
 */
export async function videoChannelKeys(ids, db = supabaseAdmin) {
  const keys = new Map();
  const settled = new Set();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += READ_CHUNK) {
    const { data, error } = await db
      .from('youtube_video_channels')
      .select('video_id, channel_url, checked_at')
      .in('video_id', unique.slice(i, i + READ_CHUNK));
    if (error) throw new Error(`youtube_video_channels: ${error.message}`);
    for (const row of data ?? []) {
      const key = row.channel_url ? creatorKey(row.channel_url) : null;
      if (key) keys.set(row.video_id, key);
      if (key || Date.parse(row.checked_at) > Date.now() - RETRY_MS) settled.add(row.video_id);
    }
  }

  const queue = unique.filter((id) => !settled.has(id)).slice(0, ASK_MAX);
  const until = Date.now() + DEADLINE_MS;
  const rows = [];
  let failed = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (queue.length > 0 && Date.now() < until && failed < PARALLEL) {
        const id = queue.shift();
        const channel = await ask(id);
        if (channel === undefined) {
          failed += 1;
          continue;
        }
        if (channel) keys.set(id, creatorKey(channel.url));
        rows.push({
          video_id: id,
          channel_name: channel?.name ?? null,
          channel_url: channel?.url ?? null,
          checked_at: new Date().toISOString(),
        });
      }
    }),
  );
  if (rows.length > 0) {
    const { error } = await db
      .from('youtube_video_channels')
      .upsert(rows, { onConflict: 'video_id' });
    if (error) logger.warn({ err: error }, '[creators] could not keep video channels');
  }
  return keys;
}
