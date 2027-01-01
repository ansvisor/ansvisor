import supabaseAdmin from '../../config/supabase.js';
import { creatorDomains, creatorKey, youtubeVideoId } from '../creators/address.js';
import { videoChannelKeys } from '../creators/video-channels.js';

/**
 * The Monday summary's line on the people and communities a brand follows
 * (Influencers, 00838): those whose new piece AI answers cited last week, a
 * piece nothing cited in the 30 days before. Read from the stored citations;
 * nothing is written to anyone.
 */

export const KIND = 'creators_week';
export const CREATORS_PATH = '/dashboard/influencers?tab=following';

/** The days before the week a piece must not have been cited in to be new. */
const BEFORE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const TITLE_MAX = 90;
/** Before 00838: nobody to follow. */
const MISSING = new Set(['42P01', 'PGRST205', 'PGRST202']);

const shift = (day, days) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** One piece under its several addresses: a video's id, else the page without its query. */
function pieceOf(raw) {
  const video = youtubeVideoId(raw);
  if (video) return video;
  try {
    const url = new URL(raw);
    return `${url.hostname}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    return raw;
  }
}

/** A title worth quoting: not the site's own name or an address, without " - YouTube", cut at a word. */
export function quotable(title) {
  const text = String(title ?? '')
    .replace(/\s+/g, ' ')
    .replace(/ [-|–] (YouTube|Medium|LinkedIn|Reddit|Facebook|Instagram|TikTok|X)$/i, '')
    .trim();
  if (text.length < 8 || !text.includes(' ') || /^https?:/i.test(text)) return null;
  if (text.length <= TITLE_MAX) return text;
  return `${text.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`;
}

/**
 * @param {string} brandId
 * @param {{ firstDay: string, lastDay: string }} range the week, Monday to Sunday
 * @returns {Promise<null | Array<{ name: string, title: string | null, answers: number }>>}
 *   the most cited first; null for none
 */
export async function readCreatorsWeek(brandId, { firstDay, lastDay }, db = supabaseAdmin) {
  const { data: stored, error } = await db
    .from('brand_creators')
    .select('creator_key, label, followed, joined_to')
    .eq('brand_id', brandId)
    .order('creator_key', { ascending: true })
    .limit(1000);
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`brand_creators: ${error.message}`);
  }
  const followed = new Map(
    (stored ?? []).filter((s) => s.followed && !s.joined_to).map((s) => [s.creator_key, s.label]),
  );
  if (followed.size === 0) return null;
  // Every account of theirs, an editor's joined ones included → the followed one.
  const mainOf = new Map([...followed.keys()].map((key) => [key, key]));
  for (const s of stored) if (followed.has(s.joined_to)) mainOf.set(s.creator_key, s.joined_to);

  const { data: urls, error: failed } = await db.rpc('citation_creator_urls', {
    p_brand_id: brandId,
    p_day_from: firstDay,
    p_day_to: lastDay,
    p_previous_from: shift(firstDay, -BEFORE_DAYS),
    p_rank_to: lastDay,
    p_domains: creatorDomains([...mainOf.keys()]),
  });
  if (failed) {
    if (MISSING.has(failed.code)) return null;
    throw new Error(`citation_creator_urls: ${failed.message}`);
  }
  const rows = urls ?? [];
  // With nothing cited before the week, everything would look new.
  if (!rows.some((row) => Number(row.previous) > 0)) return null;

  const pieces = new Map();
  for (const row of rows) {
    const id = pieceOf(row.url);
    const piece = pieces.get(id) ?? { url: row.url, title: null, answers: 0, before: 0 };
    piece.answers += Number(row.answers) || 0;
    piece.before += Number(row.previous) || 0;
    piece.title ??= quotable(row.title);
    pieces.set(id, piece);
  }
  const fresh = [...pieces.values()].filter((piece) => piece.answers > 0 && piece.before === 0);

  const videos = [...mainOf.keys()].some((key) => key.startsWith('youtube:'))
    ? fresh.map((piece) => youtubeVideoId(piece.url)).filter(Boolean)
    : [];
  const channels = videos.length ? await videoChannelKeys(videos, db) : new Map();

  const people = new Map();
  for (const piece of fresh.sort((a, b) => b.answers - a.answers)) {
    const key = creatorKey(piece.url) ?? channels.get(youtubeVideoId(piece.url));
    const main = mainOf.get(key);
    if (!main) continue;
    const person = people.get(main) ?? { name: followed.get(main), title: null, answers: 0 };
    person.title ??= piece.title;
    person.answers += piece.answers;
    people.set(main, person);
  }
  if (people.size === 0) return null;
  return [...people.values()].sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name));
}
