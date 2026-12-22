/**
 * Content-category signal evaluators — Faz 1 ships the deterministic ones
 * (readability, length, youtube-embed) and, on product pages, the
 * description's opening (#1279). The query-dependent / LLM-judged
 * signals (direct-answer, BLUF, query / sub-query / entity coverage,
 * info-density, mega-page, definitions) land in a later phase that feeds the
 * brand's tracked prompts in as the target query.
 *
 * See structure.js for the evaluator shape.
 */

import { allNodes, jsonLd, typesOf } from './helpers.js';
import { UNSPACED, pageProse, readingBand, readingEvidence, readingLevel } from './readability.js';
import { OPENING, checkDescriptionOpening } from '../product-description.js';

/**
 * The reading level of the page's main content in its language, as the
 * Content Editor imports the page and its Quality reads it
 * (signals/readability.js), so a page scores the same in both: Ateşman for
 * Turkish, Flesch for English…, with its parts as evidence. A page whose
 * content can't be found, or has too few words, gets none: its menus and
 * footer aren't its text. One with no <html lang> is read in the language
 * its words are in, English when they don't say.
 */
export const readability = {
  key: 'readability',
  evaluate(ctx) {
    const { blocks, language, tooLarge } = pageProse(ctx);
    if (tooLarge) {
      return { status: 'na', score: null, evidence: { reason: 'page too large to read' } };
    }
    const lang = language ?? 'en';
    if (UNSPACED.has(lang)) {
      return {
        status: 'na',
        score: null,
        evidence: {
          reason: 'words and sentences are not counted in this language yet',
          language: lang,
        },
      };
    }
    const level = readingLevel(blocks, lang);
    if (level === null) {
      return { status: 'na', score: null, evidence: { reason: 'not enough text' } };
    }
    const { status, score } = readingBand(level);
    return { status, score, evidence: readingEvidence(level) };
  },
};

export const length = {
  key: 'length',
  evaluate(ctx) {
    const words = ctx.wordCount;
    let status = 'fail';
    let score = 0;
    if (words >= 800 && words <= 3000) {
      status = 'pass';
      score = 1;
    } else if ((words >= 400 && words < 800) || (words > 3000 && words <= 5000)) {
      status = 'warn';
      score = 0.5;
    }
    return { status, score, evidence: { words } };
  },
};

export const youtubeEmbed = {
  key: 'youtube-embed',
  evaluate(ctx) {
    const hasEmbed =
      ctx.$(
        'iframe[src*="youtube.com"], iframe[src*="youtube-nocookie.com"], iframe[src*="youtu.be"]',
      ).length > 0;
    return {
      status: hasEmbed ? 'pass' : 'fail',
      score: hasEmbed ? 1 : 0,
      evidence: { youtubeEmbed: hasEmbed },
    };
  },
};

/** A JSON-LD value as plain text: a string, or the name of a node. */
const textOf = (value) =>
  typeof value === 'string' ? value : typeof value?.name === 'string' ? value.name : '';

/**
 * A product page's description opening (#1279): on a page with Product
 * structured data, whether the description's first 40 words or 250
 * characters name the product type and two key attributes. The description
 * is the schema's, else the page's microdata one. Other pages don't count.
 */
export const productDescriptionOpening = {
  key: 'product-description-opening',
  evaluate(ctx) {
    const product = jsonLd(ctx).nodes.find((node) =>
      typesOf(node).some((type) => type === 'product' || type === 'productgroup'),
    );
    if (!product) {
      return { status: 'na', score: null, evidence: { reason: 'not a product page' } };
    }
    const description = (
      textOf(product.description) || ctx.$('[itemprop="description"]').first().text()
    )
      .replace(/<[^>]+>/g, ' ')
      .trim();
    if (!description) {
      return { status: 'na', score: null, evidence: { reason: 'no product description' } };
    }

    const result = checkDescriptionOpening({
      description,
      productName: textOf(product.name),
      brand: textOf(product.brand),
    });
    const typeOk = result.namesType !== false;
    const attributesOk = result.attributes.length >= 2;
    const status = typeOk && attributesOk ? 'pass' : typeOk || attributesOk ? 'warn' : 'fail';
    const last = result.opening.split(' ').slice(-6).join(' ');
    const reason =
      `ChatGPT appears to stop reading a product description after about ${OPENING.words} words ` +
      `or ${OPENING.chars} characters, here at "…${last}". ` +
      `Product type named there: ${result.namesType === null ? 'unknown' : result.namesType ? 'yes' : 'no'}. ` +
      `Key attributes there: ${result.attributes.length ? result.attributes.join(', ') : 'none'}.`;
    return {
      status,
      score: status === 'pass' ? 1 : status === 'warn' ? 0.5 : 0,
      evidence: {
        reason,
        cut: result.cut,
        namesType: result.namesType,
        attributes: result.attributes,
      },
    };
  },
};

const PODCAST_PLAYER_HOST_RE =
  /(?:open\.spotify\.com\/embed\/episode|embed\.podcasts\.apple\.com|player\.simplecast\.com|share\.transistor\.fm|player\.captivate\.fm|(?:player|playlist)\.megaphone\.fm|buzzsprout\.com|embed\.acast\.com|html5-player\.libsyn\.com|podbean\.com\/player|omny\.fm|castos\.com|anchor\.fm|podcasters\.spotify\.com|art19\.com|spreaker\.com|fireside\.fm|soundcloud\.com\/player)/i;

const EPISODE_VIDEO_MIN_SECONDS = 300;
const TRANSCRIPT_MIN_WORDS = 80;
const PLAYER_PROSE_MIN_WORDS = 200;
const TIMESTAMP_RE = /\b(?:\d{1,2}:[0-5]\d:[0-5]\d|\d{1,2}:[0-5]\d)\b/g;
const SPEAKER_LINE_RE =
  /^(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+)?([A-Z][A-Za-z.'-]{1,24}(?:\s+[A-Z][A-Za-z.'-]{1,24}){0,2}|Host|Guest|Interviewer)\s*:\s+\S/;
const SPEAKER_INLINE_RE =
  /(?:^|[\n\r])\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+)?([A-Z][A-Za-z.'-]{1,24}(?:\s+[A-Z][A-Za-z.'-]{1,24}){0,2}|Host|Guest|Interviewer)\s*:\s+\S/gm;

/** Parse an ISO 8601 duration (e.g. PT12M30S, PT1H05M) to seconds, or null. */
function parseIsoDurationSeconds(raw) {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  if (!m[1] && !m[2] && !m[3] && !m[4]) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  return days * 86400 + hours * 3600 + mins * 60 + secs;
}

const wordCountOf = (str) => {
  const clean = String(str || '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? clean.split(' ').length : 0;
};

/** Whether a JSON-LD value carries a non-empty string or media object URL. */
function hasMediaValue(val) {
  if (!val) return false;
  if (typeof val === 'string') return val.trim().length > 0;
  if (Array.isArray(val)) return val.some(hasMediaValue);
  if (typeof val === 'object') {
    return Boolean(
      (typeof val.contentUrl === 'string' && val.contentUrl.trim()) ||
      (typeof val.url === 'string' && val.url.trim()),
    );
  }
  return false;
}

/** Extract transcript text from JSON-LD, a Transcript heading/section, or player-adjacent prose. */
function findTranscriptText(ctx, episodeNode, hasAudioOrPlayer) {
  if (
    typeof episodeNode?.transcript === 'string' &&
    wordCountOf(episodeNode.transcript) >= TRANSCRIPT_MIN_WORDS
  ) {
    return episodeNode.transcript;
  }

  // Dedicated transcript container by id, class, or aria-label.
  let found = '';
  ctx
    .$('[id*="transcript" i], [class*="transcript" i], [aria-label*="transcript" i]')
    .each((_, el) => {
      if (found) return;
      const text = ctx.$(el).text().trim();
      if (wordCountOf(text) >= TRANSCRIPT_MIN_WORDS) {
        found = text;
      }
    });
  if (found) return found;

  // Section headed "Transcript" (heading or <summary> inside <details>).
  ctx.$('h1, h2, h3, h4, h5, h6, summary, [role="heading"]').each((_, el) => {
    if (found) return;
    const heading = ctx.$(el).text().replace(/\s+/g, ' ').trim();
    if (!/\btranscript\b/i.test(heading)) return;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'summary') {
      const parentText = ctx.$(el).parent().text().replace(heading, '').trim();
      if (wordCountOf(parentText) >= TRANSCRIPT_MIN_WORDS) {
        found = parentText;
        return;
      }
    }
    const parts = [];
    let sib = ctx.$(el).next();
    while (sib.length > 0) {
      const sibTag = (sib[0].tagName || '').toLowerCase();
      if (/^h[1-6]$/.test(sibTag) && sibTag <= tag) break;
      parts.push(sib.text());
      sib = sib.next();
    }
    const combined = parts.join('\n').trim();
    if (wordCountOf(combined) >= TRANSCRIPT_MIN_WORDS) {
      found = combined;
      return;
    }
    const container = ctx.$(el).closest('section, article, details');
    if (container.length > 0) {
      const text = container.text().replace(heading, '').trim();
      if (wordCountOf(text) >= TRANSCRIPT_MIN_WORDS) {
        found = text;
      }
    }
  });
  if (found) return found;

  // Fallback for pages with an audio/podcast player and a substantial text block beside it.
  if (hasAudioOrPlayer) {
    const { blocks } = pageProse(ctx);
    const prose = blocks.join('\n').trim();
    if (wordCountOf(prose) >= PLAYER_PROSE_MIN_WORDS) {
      return prose;
    }
  }
  return '';
}

/** Check JSON-LD hasPart/Clip chapters or >= 2 timestamp markers in the page text. */
function detectChapters(ctx, nodes, episodeNode) {
  const hasPart = episodeNode?.hasPart;
  const parts = Array.isArray(hasPart) ? hasPart : hasPart ? [hasPart] : [];
  const hasPartClips = parts.some(
    (p) =>
      p && typeof p === 'object' && (typesOf(p).includes('clip') || p.startOffset !== undefined),
  );
  if (hasPartClips) return true;
  if (nodes.some((n) => typesOf(n).includes('clip') && n.startOffset !== undefined)) {
    return true;
  }
  const spacedText = (ctx.html || ctx.text || '')
    .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const matches = spacedText.match(TIMESTAMP_RE) || [];
  return new Set(matches).size >= 2;
}

/** Check whether speaker turns are labeled in the transcript text or markup. */
function detectSpeakers(ctx, transcriptText) {
  if (!transcriptText) return false;
  const lines = transcriptText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  let speakerTurns = 0;
  for (const line of lines) {
    if (SPEAKER_LINE_RE.test(line)) speakerTurns += 1;
  }
  if (speakerTurns >= 2) return true;

  const inlineMatches = transcriptText.match(SPEAKER_INLINE_RE) || [];
  if (inlineMatches.length >= 2) return true;

  // Also check bold/dt speaker labels like <p><strong>Host:</strong> ...</p> or <dt>Host</dt>.
  let labelCount = 0;
  ctx.$('p strong, p b, li strong, li b, dt').each((_, el) => {
    const t = ctx.$(el).text().replace(/\s+/g, ' ').trim();
    if (
      /^([A-Z][A-Za-z.'-]{1,24}(?:\s+[A-Z][A-Za-z.'-]{1,24}){0,2}|Host|Guest|Interviewer):?$/.test(
        t,
      )
    ) {
      labelCount += 1;
    }
  });
  return labelCount >= 2;
}

/**
 * Podcast and video-episode pages (#3536): checks whether an episode page gives
 * AI engines quotable text (a transcript, chapters or timestamps, speaker
 * labels, and complete PodcastEpisode markup when it's a podcast). Returns `na`
 * on non-episode pages so embedding a short video never penalizes an article.
 */
export const episodePage = {
  key: 'episode-page',
  evaluate(ctx) {
    const nodes = allNodes(jsonLd(ctx).nodes);
    const podcastNode = nodes.find((n) => typesOf(n).includes('podcastepisode')) || null;
    const longVideoNode =
      nodes.find((n) => {
        if (!typesOf(n).includes('videoobject')) return false;
        const secs = parseIsoDurationSeconds(n.duration);
        return secs !== null && secs >= EPISODE_VIDEO_MIN_SECONDS;
      }) || null;

    const hasAudioTag = ctx.$('audio').length > 0;
    let hasPodcastEmbed = false;
    ctx.$('iframe[src]').each((_, el) => {
      const src = ctx.$(el).attr('src') || '';
      if (PODCAST_PLAYER_HOST_RE.test(src)) hasPodcastEmbed = true;
    });

    const isPodcast = Boolean(podcastNode) || hasAudioTag || hasPodcastEmbed;
    const isEpisode = isPodcast || Boolean(longVideoNode);
    if (!isEpisode) {
      return { status: 'na', score: null, evidence: { reason: 'not an episode page' } };
    }

    const episodeNode = podcastNode || longVideoNode;
    const transcriptText = findTranscriptText(ctx, episodeNode, hasAudioTag || hasPodcastEmbed);
    const hasTranscript = Boolean(transcriptText);
    const hasChapters = detectChapters(ctx, nodes, episodeNode);
    const hasSpeakers = detectSpeakers(ctx, transcriptText);

    const missingPodcastFields = [];
    if (isPodcast) {
      if (!podcastNode) {
        missingPodcastFields.push('PodcastEpisode', 'name', 'datePublished', 'associatedMedia');
      } else {
        if (!textOf(podcastNode.name).trim()) missingPodcastFields.push('name');
        if (typeof podcastNode.datePublished !== 'string' || !podcastNode.datePublished.trim()) {
          missingPodcastFields.push('datePublished');
        }
        if (!hasMediaValue(podcastNode.associatedMedia)) {
          missingPodcastFields.push('associatedMedia');
        }
      }
    }
    const podcastMarkupComplete = isPodcast ? missingPodcastFields.length === 0 : null;

    let status = 'fail';
    let score = 0;
    if (isPodcast) {
      if (hasTranscript && podcastMarkupComplete && (hasChapters || hasSpeakers)) {
        status = 'pass';
        score = 1;
      } else if (hasTranscript || hasChapters || podcastMarkupComplete) {
        status = 'warn';
        score = 0.5;
      }
    } else if (hasTranscript && (hasChapters || hasSpeakers)) {
      status = 'pass';
      score = 1;
    } else if (hasTranscript || hasChapters) {
      status = 'warn';
      score = 0.5;
    }

    return {
      status,
      score,
      evidence: {
        episodeKind: isPodcast ? 'podcast' : 'video',
        hasTranscript,
        hasChapters,
        hasSpeakers,
        ...(isPodcast ? { podcastMarkupComplete, missingPodcastFields } : {}),
      },
    };
  },
};

export const contentSignals = [
  readability,
  length,
  youtubeEmbed,
  productDescriptionOpening,
  episodePage,
];
