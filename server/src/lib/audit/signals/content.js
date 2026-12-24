/**
 * Content-category signal evaluators — Faz 1 ships the deterministic ones
 * (readability, section length and answers, length, youtube-embed,
 * promotional tone, episode pages) and, on product pages, the
 * description's opening (#1279). The query-dependent / LLM-judged
 * signals (direct-answer, BLUF, query / sub-query / entity coverage,
 * info-density, mega-page, definitions) land in a later phase that feeds the
 * brand's tracked prompts in as the target query.
 *
 * See structure.js for the evaluator shape.
 */

import { countPhrases, jsonLd, typesOf } from './helpers.js';
import { guessLanguage, langAttribute } from './language.js';
import {
  UNSPACED,
  countWords,
  pageProse,
  readingBand,
  readingEvidence,
  readingLevel,
  sentencesOf,
} from './readability.js';
import { OPENING, checkDescriptionOpening } from '../product-description.js';
import {
  EPISODE,
  chapterCount,
  episodeKind,
  episodeNodes,
  podcastMarkupMissing,
  transcriptLines,
  transcriptSpeakers,
} from './episode.js';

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

export const SECTION_LENGTH = {
  minSections: 3,
  minWords: 50,
  maxWords: 400,
  pass: 0.7,
  warn: 0.4,
};

export const sectionLength = {
  key: 'section-length',
  evaluate(ctx) {
    const { sections, language, tooLarge } = pageProse(ctx);
    const na = (reason) => ({ status: 'na', score: null, evidence: { reason } });
    if (tooLarge) return na('page too large to read');
    if (UNSPACED.has(language)) return na('words are not counted in this language yet');
    const { minSections, minWords, maxWords, pass, warn } = SECTION_LENGTH;
    if (sections.length < minSections) return na(`fewer than ${minSections} sections`);

    let shortest = sections[0];
    let longest = sections[0];
    let inRange = 0;
    for (const section of sections) {
      if (section.words < shortest.words) shortest = section;
      if (section.words > longest.words) longest = section;
      if (section.words >= minWords && (section.words <= maxWords || section.structured)) inRange++;
    }
    const share = inRange / sections.length;
    const describe = ({ heading, words }) => ({ heading, words });
    return {
      status: share >= pass ? 'pass' : share >= warn ? 'warn' : 'fail',
      score: share >= pass ? 1 : share >= warn ? 0.5 : 0,
      evidence: {
        sections: sections.length,
        inRange,
        shortest: describe(shortest),
        longest: describe(longest),
      },
    };
  },
};

/**
 * Answer-first sections: a section opens with its answer when the first
 * block under its heading is a paragraph of `minWords` to `maxWords` words
 * whose first sentence isn't a question. Pass from `pass` of the sections,
 * warn from `warn`; n/a with fewer than `minSections`.
 */
export const SECTION_ANSWERS = {
  minSections: 2,
  minWords: 4,
  maxWords: 60,
  pass: 0.7,
  warn: 0.4,
  shown: 5,
};

/** Why a section's opening isn't its answer, or null when it is. */
function openingProblem(first, language) {
  const { minWords, maxWords } = SECTION_ANSWERS;
  if (!first || first.tag !== 'p') return 'no paragraph first';
  const words = countWords(first.text);
  if (words < minWords) return 'too short';
  if (words > maxWords) return `longer than ${maxWords} words`;
  const [sentence = ''] = sentencesOf(first.text, language);
  if (/[?？؟]["'”’»)\]]*$/.test(sentence.trim())) return 'opens with a question';
  return null;
}

export const sectionAnswers = {
  key: 'section-answers',
  evaluate(ctx) {
    const { blocks, language, tooLarge } = pageProse(ctx);
    const na = (reason) => ({ status: 'na', score: null, evidence: { reason } });
    if (tooLarge) return na('page too large to read');
    const lang = language ?? 'en';
    if (UNSPACED.has(lang)) return na('words are not counted in this language yet');

    // Each H2 or H3 and the blocks under it; a heading with none before the next is a group's title.
    const sections = [];
    for (const block of blocks) {
      if (block.tag === 'h2' || block.tag === 'h3')
        sections.push({ heading: block.text, body: [] });
      else if (block.tag === 'h1') sections.push(null);
      else sections.at(-1)?.body.push(block);
    }
    const counted = sections.filter((s) => s && s.body.length > 0);
    const { minSections, pass, warn, shown } = SECTION_ANSWERS;
    if (counted.length < minSections) return na(`fewer than ${minSections} sections`);

    const missing = counted
      .map((s) => ({ heading: s.heading.slice(0, 160), problem: openingProblem(s.body[0], lang) }))
      .filter((s) => s.problem);
    const answered = counted.length - missing.length;
    const share = answered / counted.length;
    return {
      status: share >= pass ? 'pass' : share >= warn ? 'warn' : 'fail',
      score: share >= pass ? 1 : share >= warn ? 0.5 : 0,
      evidence: {
        sections: counted.length,
        answered,
        missing: missing.slice(0, shown),
        language: lang,
      },
    };
  },
};

/**
 * Hype words and phrases, by language, as `hypeText` reads them: claims
 * that sell rather than inform. Only these languages are read.
 */
export const HYPE_PHRASES = {
  en: [
    'best-in-class',
    'best in class',
    'world-class',
    'world class',
    "world's best",
    'best ever',
    'revolutionary',
    'game-changing',
    'game changer',
    'game-changer',
    'unbeatable',
    'unparalleled',
    'unmatched',
    'unrivaled',
    'unrivalled',
    'second to none',
    'groundbreaking',
    'ground-breaking',
    'cutting-edge',
    'state-of-the-art',
    'industry-leading',
    'market-leading',
    'next-level',
    'mind-blowing',
    'jaw-dropping',
    'life-changing',
    'breathtaking',
    'incredible',
    'amazing',
    'awesome',
    'ultimate',
    'top-notch',
    'must-have',
    'like never before',
    'once-in-a-lifetime',
    'supercharge',
    'skyrocket',
    'act now',
    "don't miss",
    'limited time',
    '#1',
    'number one',
  ],
  tr: [
    'eşsiz',
    'rakipsiz',
    'en iyi',
    'en iyisi',
    'devrim niteliğinde',
    'devrim yaratan',
    'çığır açan',
    'benzersiz',
    'muhteşem',
    'inanılmaz',
    'mükemmel',
    'kusursuz',
    'harika',
    'efsane',
    'bir numara',
    '1 numara',
    'sektör lideri',
    'sektörün lideri',
    'dünya standartlarında',
    'son teknoloji',
    'tartışmasız',
    'kaçırmayın',
    'sınırlı süre',
    'fırsatı kaçırma',
  ],
};

/**
 * A page warns from this many hype phrases and exclamation marks per 1,000
 * words of main text; under `minWords` words, or in a language without a
 * list, it isn't read.
 */
export const PROMOTIONAL_TONE = { per1000: 6, minWords: 300, shown: 5 };

/** Text as hype phrases are matched in: Turkish's dotted and dotless i read as i, one space between words. */
const hypeText = (text) =>
  String(text ?? '')
    .replace(/[İı]/g, 'i')
    .replace(/[’‘]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** What isn't the page's own voice: quotations, reviews and testimonials, and the site's frame. */
const NOT_OWN_TAGS = new Set(
  'blockquote q header nav footer aside form button template noscript svg'.split(' '),
);
/** A class or id naming reviews or testimonials ("product-reviews", not "preview"). */
const REVIEW = /(?<![a-z])(?:reviews?|testimonials?|yorum\w*)(?![a-z])/i;

function notOwnVoice(node) {
  if (NOT_OWN_TAGS.has(node.name.toLowerCase())) return true;
  const a = node.attribs ?? {};
  return (
    a.role === 'navigation' ||
    a.itemprop === 'review' ||
    /review/i.test(a.itemtype ?? '') ||
    REVIEW.test(a.class ?? '') ||
    REVIEW.test(a.id ?? '')
  );
}

/** The main area's own text: its words, a space between elements, without what isn't its voice. */
function ownVoiceText($) {
  const main =
    ['main', '[role="main"]', 'article']
      .map((selector) => $(selector).first())
      .find((found) => found.length) ?? $('body');
  const parts = [];
  const stack = [...(main[0]?.children ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'text') {
      parts.push(node.data);
      continue;
    }
    if (node.type !== 'tag' || notOwnVoice(node)) continue;
    const children = node.children ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

export const promotionalTone = {
  key: 'promotional-tone',
  evaluate(ctx) {
    const na = (reason) => ({ status: 'na', score: null, evidence: { reason } });
    const language = langAttribute(ctx.$('html').attr('lang')) ?? guessLanguage(ctx.text);
    const phrases = HYPE_PHRASES[language];
    if (!phrases) return na('hype words are not listed for this language yet');
    const raw = ownVoiceText(ctx.$);
    const words = countWords(raw);
    if (words < PROMOTIONAL_TONE.minWords) {
      return na(`fewer than ${PROMOTIONAL_TONE.minWords} words of main text`);
    }

    const text = hypeText(raw);
    const found = phrases
      .map((phrase) => ({
        phrase,
        count: countPhrases(text, [hypeText(phrase)], { wholeWord: true }),
      }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count);
    const hype = found.reduce((sum, p) => sum + p.count, 0);
    const exclamations = (raw.match(/!/g) ?? []).length;
    const per1000 = ((hype + exclamations) / words) * 1000;
    const evidence = {
      words,
      hypePhrases: hype,
      exclamations,
      per1000Words: Number(per1000.toFixed(1)),
      top: found.slice(0, PROMOTIONAL_TONE.shown),
      language,
    };
    if (per1000 < PROMOTIONAL_TONE.per1000) return { status: 'pass', score: 1, evidence };
    const named = found
      .slice(0, 3)
      .map((p) => `"${p.phrase}"`)
      .join(', ');
    const reason = `${evidence.per1000Words} hype words and exclamation marks per 1,000 words${named ? `, most often ${named}` : ''}.`;
    return { status: 'warn', score: 0.5, evidence: { ...evidence, reason } };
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

/**
 * A podcast or video episode page gives engines text to quote: a transcript
 * on the page, chapters or timestamps, the speakers named in the transcript,
 * and on a podcast PodcastEpisode markup with its name, date and media.
 * Every other page is n/a: an embedded video alone doesn't make one.
 * Pass with a transcript and all but one of the rest; warn with a
 * transcript or chapters; fail with neither.
 */
export const episodePage = {
  key: 'episode-page',
  evaluate(ctx) {
    const nodes = episodeNodes(ctx);
    const kind = episodeKind(ctx, nodes);
    if (!kind) return { status: 'na', score: null, evidence: { reason: 'not an episode page' } };

    const transcript = transcriptLines(ctx, nodes);
    const speakers = transcript.lines.length ? transcriptSpeakers(transcript.lines) : [];
    const chapters = chapterCount(ctx, nodes);
    const markupMissing = kind === 'podcast' ? podcastMarkupMissing(nodes) : [];
    const checks = {
      transcript: transcript.lines.length > 0,
      chapters: chapters.count > 0,
      speakers: speakers.length >= EPISODE.speakers,
      ...(kind === 'podcast' ? { markup: markupMissing.length === 0 } : {}),
    };
    const keys = Object.keys(checks);
    const found = keys.filter((k) => checks[k]);
    const missing = keys.filter((k) => !checks[k]);
    const status =
      checks.transcript && missing.length <= 1
        ? 'pass'
        : checks.transcript || checks.chapters
          ? 'warn'
          : 'fail';
    const notes = {
      transcript: 'no transcript on the page',
      chapters: 'no chapters or timestamps',
      speakers: 'no speaker names in the transcript',
      markup:
        markupMissing[0] === 'PodcastEpisode markup'
          ? 'no PodcastEpisode markup'
          : `PodcastEpisode markup is missing ${markupMissing.join(', ')}`,
    };
    return {
      status,
      score: status === 'fail' ? 0 : Number((found.length / keys.length).toFixed(2)),
      evidence: {
        kind,
        found,
        transcriptWords: transcript.words,
        chapters: chapters.count,
        speakers: speakers.slice(0, 5),
        ...(missing.length > 0
          ? { reason: `Episode page: ${missing.map((k) => notes[k]).join('; ')}.` }
          : {}),
      },
    };
  },
};

export const contentSignals = [
  readability,
  sectionLength,
  sectionAnswers,
  promotionalTone,
  length,
  youtubeEmbed,
  episodePage,
  productDescriptionOpening,
];
