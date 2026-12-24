/**
 * Podcast and video episode pages, read from the HTML and JSON-LD the audit
 * already has: whether a page is one, and the text it gives engines to quote
 * (a transcript with its speakers, chapters). Audio, video and transcript
 * files are never fetched.
 */

import * as cheerio from 'cheerio';
import { allNodes, jsonLd, typesOf } from './helpers.js';
import { countWords } from './readability.js';

/** Thresholds: a long video, a transcript's least words, chapters' least timestamps, speakers. */
export const EPISODE = { minVideoSeconds: 300, transcriptWords: 150, timestamps: 3, speakers: 2 };

const EPISODE_TYPES = new Set(['podcastepisode', 'radioepisode']);

/** Podcast players' embed hosts (an iframe's src). */
const PODCAST_PLAYERS =
  /^https?:\/\/(?:open\.spotify\.com\/embed(?:-podcast)?\/(?:episode|show)|embed\.podcasts\.apple\.com|player\.simplecast\.com|(?:[\w-]+\.)?buzzsprout\.com|html5-player\.libsyn\.com|(?:www\.)?podbean\.com\/player|playlist\.megaphone\.fm|share\.transistor\.fm|player\.captivate\.fm|widget\.spreaker\.com|omny\.fm\/shows|w\.soundcloud\.com\/player|anchor\.fm\/[^/]+\/embed|creators\.spotify\.com\/pod\/[^/]+\/embed|player\.fireside\.fm|embed\.acast\.com|(?:www\.)?podomatic\.com)/i;

/** A read-aloud widget's audio ("listen to this article") is not an episode. */
const READ_ALOUD =
  /(?:beyondwords|trinity|play\.?ht|speechify|instaread|ad-?auris|text-?to-?speech|\btts\b|read-?aloud|listen-?to-?(?:this|article)|narrat)/i;

/** "Transcript" and its words in English and Turkish, in a heading, a summary or an id/class. */
const TRANSCRIPT_WORD = /transcript|transkript|deşifre|desifre|metin dökümü|metin dokumu/i;

/** A timestamp such as 0:00, 12:34 or 1:02:03, not part of a longer number or time. */
const TIMESTAMP = /(?<![\d:.])(?:\d{1,2}:)?[0-5]?\d:[0-5]\d(?![\d:])/g;

/**
 * A speaker's turn: a line opening with a name (one to three capitalized
 * words) and a colon, after an optional timestamp, such as "Jane Doe: …".
 */
const SPEAKER_TURN =
  /^\s*(?:[[(]?(?:\d{1,2}:)?\d{1,2}:\d{2}[\])]?\s*[-–]?\s*)?(\p{Lu}[\p{L}.'’-]+(?:\s\p{Lu}[\p{L}.'’-]*){0,2})\s?:\s+\S/u;

/** An ISO 8601 duration (PT1H2M3S) in seconds, or null. */
export function durationSeconds(value) {
  const m =
    /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(
      String(value ?? '').trim(),
    );
  if (!m || m[0].toUpperCase() === 'P' || m[0].toUpperCase() === 'PT') return null;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

/**
 * Whether the page is an episode page, and which kind: 'podcast' from
 * PodcastEpisode markup, an <audio> element (not a read-aloud widget) or a
 * podcast player's embed; 'video' from VideoObject markup over five
 * minutes. An embedded video alone doesn't make one.
 */
export function episodeKind(ctx, nodes) {
  if (nodes.some((n) => typesOf(n).some((t) => EPISODE_TYPES.has(t)))) return 'podcast';
  const $ = ctx.$;
  const audio = $('audio')
    .toArray()
    .some((el) => {
      const sources = [
        $(el).attr('src'),
        ...$(el)
          .find('source')
          .map((_, s) => $(s).attr('src'))
          .get(),
      ];
      const around = $(el)
        .parents()
        .addBack()
        .toArray()
        .map((p) => `${$(p).attr('id') ?? ''} ${$(p).attr('class') ?? ''}`)
        .join(' ');
      return !READ_ALOUD.test(`${sources.join(' ')} ${around}`);
    });
  if (audio) return 'podcast';
  const player = $('iframe[src]')
    .toArray()
    .some((el) => PODCAST_PLAYERS.test($(el).attr('src').trim()));
  if (player) return 'podcast';
  const longVideo = nodes.some(
    (n) =>
      typesOf(n).includes('videoobject') &&
      (durationSeconds(n.duration) ?? 0) > EPISODE.minVideoSeconds,
  );
  return longVideo ? 'video' : null;
}

/** An element's text with a line break between its blocks. */
function linesOf($, el) {
  const html = $.html(el).replace(
    /<(?:br|\/p|\/li|\/div|\/dd|\/dt|\/h\d|\/tr|\/blockquote)\b[^>]*>/gi,
    '\n',
  );
  return cheerio
    .load(html, null, false)
    .text()
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * The page's transcript as lines: the longest of an element named for one
 * (id or class), a <details> whose summary says so, the blocks under a
 * heading that says so (up to the next heading as high), and the markup's
 * `transcript`. Empty when none has enough words.
 */
export function transcriptLines(ctx, nodes) {
  const $ = ctx.$;
  const candidates = [];
  $('[id], [class]').each((_, el) => {
    if (['script', 'style', 'template', 'button', 'a'].includes(el.tagName)) return;
    if (TRANSCRIPT_WORD.test(`${$(el).attr('id') ?? ''} ${$(el).attr('class') ?? ''}`)) {
      candidates.push(linesOf($, el));
    }
  });
  $('details').each((_, el) => {
    if (TRANSCRIPT_WORD.test($(el).children('summary').first().text())) {
      candidates.push(linesOf($, el).slice(1));
    }
  });
  $('h2, h3, h4').each((_, el) => {
    if (!TRANSCRIPT_WORD.test($(el).text())) return;
    const level = Number(el.tagName[1]);
    const lines = [];
    for (let next = $(el).next(); next.length; next = next.next()) {
      const tag = next.get(0).tagName;
      if (/^h[1-6]$/.test(tag) && Number(tag[1]) <= level) break;
      lines.push(...linesOf($, next.get(0)));
    }
    candidates.push(lines);
  });
  for (const node of nodes) {
    if (typeof node.transcript === 'string') candidates.push(node.transcript.split(/\n+/));
  }
  const best = candidates
    .map((lines) => ({ lines, words: countWords(lines.join(' ')) }))
    .reduce((a, b) => (b.words > a.words ? b : a), { lines: [], words: 0 });
  return best.words >= EPISODE.transcriptWords ? best : { lines: [], words: best.words };
}

/** The speakers named at the start of at least two transcript lines each. */
export function transcriptSpeakers(lines) {
  const turns = new Map();
  for (const line of lines) {
    const name = SPEAKER_TURN.exec(line)?.[1];
    if (name && name.length > 1) turns.set(name, (turns.get(name) ?? 0) + 1);
  }
  return [...turns].filter(([, n]) => n >= 2).map(([name]) => name);
}

/**
 * Chapters: Clip nodes in the markup (hasPart), or timestamps in the page's
 * text, at least three different ones, one of them the start (0:00).
 */
export function chapterCount(ctx, nodes) {
  const clips = nodes.filter((n) => typesOf(n).includes('clip')).length;
  if (clips >= 2) return { from: 'markup', count: clips };
  const stamps = new Set((ctx.text ?? '').match(TIMESTAMP) ?? []);
  const start = [...stamps].some((s) => /^0{1,2}(?::00){1,2}$/.test(s));
  return { from: 'text', count: start && stamps.size >= EPISODE.timestamps ? stamps.size : 0 };
}

/** A PodcastEpisode's missing fields among name, datePublished and associatedMedia. */
export function podcastMarkupMissing(nodes) {
  const episodes = nodes.filter((n) => typesOf(n).some((t) => EPISODE_TYPES.has(t)));
  const fields = ['name', 'datePublished', 'associatedMedia'];
  if (episodes.length === 0) return ['PodcastEpisode markup'];
  return episodes
    .map((n) => fields.filter((f) => n[f] == null || n[f] === ''))
    .reduce((a, b) => (b.length < a.length ? b : a));
}

/** Every typed JSON-LD node of the page, nested ones too. */
export const episodeNodes = (ctx) => allNodes(jsonLd(ctx).nodes);
