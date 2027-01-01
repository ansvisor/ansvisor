/**
 * Parses an AI response to extract brand visibility metrics.
 * Mentions and citations are computed locally; sentiment comes from AI.
 */

import { stripEntityMarkup } from './entity-markup.js';
import { ownBrandNames } from './brand-aliases.js';
import { withoutAnswerSources } from './answer-sources.js';
import { formReader } from './answer-forms.js';
import { placeReader, withoutClosingLinks } from './answer-place.js';
import { givesAddress, siteNameRanges, siteStem } from './site-names.js';

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const WORD_END = /[\p{L}\p{N}_]$/u;
const WORD_START = /^[\p{L}\p{N}_]/u;

/**
 * Strip markdown link URLs so only display text remains.
 * "[label](https://example.com/path)" → "label"
 * A link glued to a word keeps a space between them, so the word stays a
 * whole word: "Acme[acme.com](https://acme.com)" → "Acme acme.com".
 * Also removes bare URLs (https://...) that aren't inside markdown links.
 */
function stripUrls(text) {
  let cleaned = text.replace(/\[([^\]]*)\]\([^)]+\)/g, (link, label, at, whole) => {
    const before = WORD_END.test(whole.slice(Math.max(0, at - 2), at)) ? ' ' : '';
    const after = WORD_START.test(whole.slice(at + link.length, at + link.length + 2)) ? ' ' : '';
    return `${before}${label}${after}`;
  });
  cleaned = cleaned.replace(/https?:\/\/[^\s)>\]]+/g, '');
  return cleaned;
}

/** Our brand's names, its other names' and its domains. */
const ownTerms = (brand) => [...ownBrandNames(brand), ...(brand?.domains || [])].filter(Boolean);

/**
 * The answer as its reader sees it, for matching names: ChatGPT's entity tags
 * replaced by the names they stand for (their other attributes would count as
 * mentions), Google AI Mode's sources left out (answer-sources.js), URLs
 * stripped. A brand or competitor named after its site and called by its
 * first part is written out in full (site-names.js), so it is matched as its
 * name is. `whole` is the answer the text is a part of, when it is one.
 */
function matchableText(text, brand = null, competitors = [], whole = text) {
  return stripUrls(
    withSiteNames(withoutAnswerSources(stripEntityMarkup(text)), brand, competitors, whole),
  );
}

/** A brand or competitor as siteNameRanges reads it. */
const siteEntity = (names, domains) => ({ names, domains: (domains || []).filter(Boolean) });

/**
 * "Acme, Globex and Initech" → "acme.com, Globex and Initech" for a brand named
 * acme.com. `whole` is the answer with its sources, which name the sites it used.
 */
function withSiteNames(text, brand, competitors, whole) {
  const entities = [
    ...(brand ? [siteEntity(ownBrandNames(brand), brand.domains)] : []),
    ...(competitors || []).map((comp) =>
      siteEntity(competitorTerms(comp), competitorDomains(comp)),
    ),
  ];
  const edits = [];
  for (const entity of entities) {
    const full = entity.names.find((name) => siteStem(name));
    if (!full) continue;
    const others = entities.filter((e) => e !== entity).flatMap((e) => e.names);
    const cited = givesAddress(whole, entity);
    for (const [start, end] of siteNameRanges(text, entity, others, { cited })) {
      edits.push([start, end, full]);
    }
  }
  if (edits.length === 0) return text;
  let out = '';
  let at = 0;
  for (const [start, end, full] of edits.sort((a, b) => a[0] - b[0])) {
    if (start < at) continue;
    out += text.slice(at, start) + full;
    at = end;
  }
  return out + text.slice(at);
}

// Scripts written without spaces between words (Chinese, Japanese, Thai…) and
// Korean, whose particles attach to the noun: a name there is always flanked
// by other letters, so a boundary check would never let it match.
const UNSPACED_SCRIPT =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/**
 * Case-insensitive regex matching a name as a whole word (#871).
 *
 * `\b` only knows ASCII word characters, so a name starting or ending with an
 * accented letter ("Ümit") or punctuation ("C++") never matched. The boundary
 * is now a Unicode letter/number lookaround, applied only on a side where the
 * name ends in a word character of a space-separated script.
 *
 * Underscores beside a name are markdown's emphasis ("_Acme_", "__Acme__")
 * unless a letter or number stands beyond them: "my_acme" and "acme_tools" are
 * other words. web/src/lib/mention-match.ts has the same rule.
 */
function nameRegex(term, flags) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const needsBoundary = (ch) => WORD_CHAR.test(ch) && !UNSPACED_SCRIPT.test(ch);
  const chars = [...term];
  const before = needsBoundary(chars[0]) ? '(?<![\\p{L}\\p{N}]_*)' : '';
  const after = needsBoundary(chars[chars.length - 1]) ? '(?!_*[\\p{L}\\p{N}])' : '';
  return new RegExp(`${before}${escaped}${after}`, `${flags}u`);
}

/**
 * Where any of the names appears, as [start, end) ranges in order. Names found
 * at the same place count once, the longest there: "Lacoste (Eren)" is one
 * mention, not one for each of its names, and "acme.com" is one, not one for
 * the name and one for the domain.
 */
function nameRanges(text, names) {
  const found = [];
  for (const name of new Set(names)) {
    if (!name) continue;
    for (const match of text.matchAll(nameRegex(name, 'gi'))) {
      found.push([match.index, match.index + match[0].length]);
    }
  }
  return apart(found);
}

/** Ranges in order, each place once: the longest of those that start or fall together. */
function apart(found) {
  const ranges = [];
  let end = -1;
  for (const range of found.sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    if (range[0] < end) continue;
    ranges.push(range);
    end = range[1];
  }
  return ranges;
}

/**
 * A short quote of the answer around the brand's first mention, for the
 * Action Center's mention evidence (AC-001): the same name and domain
 * matching as the mention count, on the answer stripped of links and
 * markdown marks, cut to about `radius` characters on each side. Null when
 * the answer does not name the brand.
 */
export function mentionExcerpt(text, brand, radius = 110) {
  // Markdown's marks only: headings, quotes and list bullets at the start of
  // a line, bold and code anywhere. A "#1" or "A > B" in a sentence stays.
  const clean = stripUrls(withoutAnswerSources(String(text ?? '')))
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/^[ \t]*[*+-][ \t]+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  let at = -1;
  let length = 0;
  for (const term of [...ownBrandNames(brand), ...(brand?.domains ?? [])].filter(Boolean)) {
    const index = firstOccurrenceIndex(clean, term);
    if (index >= 0 && (at < 0 || index < at)) {
      at = index;
      length = term.length;
    }
  }
  if (at < 0) return null;
  // Cut on spaces, so the quote starts and ends on whole words.
  let start = Math.max(0, at - radius);
  if (start > 0) {
    const space = clean.indexOf(' ', start);
    start = space >= 0 && space < at ? space + 1 : start;
  }
  let end = Math.min(clean.length, at + length + radius);
  if (end < clean.length) {
    const space = clean.lastIndexOf(' ', end);
    end = space > at + length ? space : end;
  }
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}

/**
 * Normalized hostname of a URL ("https://www.FOO.com/bar" → "foo.com").
 * Mirrors extractHostname in web/src/lib/citations/classify.ts — keep the two
 * in sync: citation_count must agree with the Citations page's read-time
 * classification, or the same metric shows different numbers per surface.
 */
export function extractHostname(rawUrl) {
  if (!rawUrl) return null;
  try {
    const url = new URL(String(rawUrl).trim());
    let host = url.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    return host || null;
  } catch {
    const match = String(rawUrl).match(/^(?:https?:\/\/)?(?:www\.)?([^/\s?#]+)/i);
    return match ? match[1].toLowerCase() : null;
  }
}

/**
 * Whether a URL is on one of the brand's own domains: exact host or
 * subdomain match, same rule as the web classifier's 'you' category. The old
 * substring check (url.includes(domain)) also matched the brand's domain
 * inside another site's path or query string, and disagreed with the
 * Citations page over www/subdomain variants.
 */
export function ownDomainMatcher(brandDomains) {
  const normalized = (brandDomains || [])
    .map(
      (d) =>
        extractHostname(d) ??
        String(d ?? '')
          .trim()
          .toLowerCase(),
    )
    .filter(Boolean);
  return (url) => {
    const host = extractHostname(url || '');
    return Boolean(host) && normalized.some((d) => host === d || host.endsWith(`.${d}`));
  };
}

/** Count the citations that point at one of the brand's own domains. */
export function countOwnDomainCitations(citations, brandDomains) {
  const isOwn = ownDomainMatcher(brandDomains);
  let count = 0;
  for (const cite of citations || []) {
    if (isOwn(cite?.url)) count++;
  }
  return count;
}

/**
 * A source's identity within one answer: the same page cited twice (a
 * provider repeats a URL for each passage it supports) is one source. Host
 * without "www.", lowercased; path, query kept; the fragment and a trailing
 * slash dropped.
 */
function sourceKey(rawUrl) {
  const url = String(rawUrl).trim();
  try {
    const parsed = new URL(url);
    let host = parsed.hostname.toLowerCase();
    if (host.startsWith('www.')) host = host.slice(4);
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${host}${path}${parsed.search}`;
  } catch {
    return url
      .toLowerCase()
      .replace(/^(?:https?:\/\/)?(?:www\.)?/, '')
      .replace(/#.*$/, '')
      .replace(/\/+$/, '');
  }
}

/**
 * Citation position (#3646): where the brand's own site first appears among
 * an answer's sources, 1 being the first source shown. Sources are counted in
 * the provider's order (the stored array), each distinct page once: a page
 * repeated further down keeps its first place and doesn't push the ones after
 * it back. Entries with no URL are not sources. Of several pages on the
 * brand's domains, the first one counts. Null when the answer cites none of
 * them, so it is set exactly when citation_count is above 0 (the same
 * ownDomainMatcher decides both).
 */
export function ownCitationPosition(citations, brandDomains) {
  if (!Array.isArray(citations) || citations.length === 0) return null;
  const isOwn = ownDomainMatcher(brandDomains);
  const seen = new Set();
  let rank = 0;
  for (const cite of citations) {
    const url = typeof cite?.url === 'string' ? cite.url.trim() : '';
    if (!url) continue;
    const key = sourceKey(url);
    if (seen.has(key)) continue;
    seen.add(key);
    rank += 1;
    if (isOwn(url)) return rank;
  }
  return null;
}

/**
 * Count how many times the brand (any of its names or domains) is mentioned
 * in an AI response, as parseResponse counts it: given the competitors it is
 * given, both agree. Used to short-circuit sentiment analysis when the brand
 * isn't mentioned.
 */
export function countBrandMentions(text, brand, competitors = []) {
  return nameRanges(matchableText(text, brand, competitors), ownTerms(brand)).length;
}

/**
 * The sentiment an answer is saved with when no model is asked, or null when
 * one should be: neutral when the answer doesn't name the brand, or when
 * Ansvisor staff turned sentiment off for the brand (`sentimentEnabled`
 * false, from brands.sentiment_enabled, 00622).
 */
export function unanalysedSentiment(mentionCount, brand) {
  if (mentionCount <= 0)
    return { sentiment: 'neutral', confidence: 0, reason: 'Brand not mentioned' };
  if (brand?.sentimentEnabled === false) {
    return { sentiment: 'neutral', confidence: 0, reason: 'Sentiment is off for this brand' };
  }
  return null;
}

/**
 * Where the brand (any of its names or domains) appears in the text, as
 * [start, end) character ranges in order. Same matching as countBrandMentions,
 * but on the text as given, so the ranges index into it.
 */
export function brandMentionRanges(text, brand, competitors = []) {
  const names = ownBrandNames(brand);
  const others = competitors.flatMap(competitorTerms);
  return apart([
    ...nameRanges(text, ownTerms(brand)),
    ...siteNameRanges(text, siteEntity(names, brand.domains), others),
  ]);
}

/**
 * First word-boundary occurrence index of a term (case-insensitive), or -1.
 */
function firstOccurrenceIndex(text, term) {
  if (!term) return -1;
  const match = nameRegex(term, 'i').exec(text);
  return match ? match.index : -1;
}

/**
 * The names a competitor is matched by: its name and domain, as always, and
 * (00543) the names and domains of the competitors merged into it, which
 * count as its own from the merge on (competitor-aliases.js). A merged name
 * or domain is taken once, and not when it is one of the kept one's own, so
 * it isn't counted twice.
 */
function competitorTerms(comp) {
  const own = [comp.name, ...(comp.domain ? [comp.domain] : [])];
  return [...own, ...mergedTerms(own, [...(comp.aliases || []), ...(comp.aliasDomains || [])])];
}

/**
 * A competitor_mentions entry's sentiment fields: `sentiment` and its short
 * `sentiment_reason`, when the analysis read the competitor and the answer
 * names it; nothing otherwise, so an entry without them reads "not analysed".
 */
function rivalSentimentFields(read, mentionCount) {
  if (!read || mentionCount <= 0) return {};
  return {
    sentiment: read.sentiment,
    ...(read.reason ? { sentiment_reason: String(read.reason).slice(0, 300) } : {}),
  };
}

/**
 * The tracked competitors the answer names (by competitorTerms, on matchable
 * text, as their mention count), in the order given: the ones the answer's
 * single sentiment analysis also reads (sentiment.js analyzeAnswerSentimentAI).
 */
export function namedCompetitors(text, competitors = [], brand = null) {
  const clean = matchableText(text ?? '', brand, competitors);
  return competitors.filter((comp) => nameRanges(clean, competitorTerms(comp)).length > 0);
}

/**
 * Where any of a competitor's names (competitorTerms) appears in the text as
 * given, as [start, end) ranges in order: the excerpt the sentiment model
 * reads keeps the text around them.
 */
export function competitorMentionRanges(text, comp) {
  const names = competitorTerms(comp);
  return apart([
    ...nameRanges(text, names),
    ...siteNameRanges(text, siteEntity(names, competitorDomains(comp))),
  ]);
}

/** A competitor's domains: its own and (00543) those merged into it. */
function competitorDomains(comp) {
  const own = comp.domain ? [comp.domain] : [];
  return [...own, ...mergedTerms(own, comp.aliasDomains || [])];
}

/** The merged names not already among `own`, each once, case aside. */
function mergedTerms(own, merged) {
  const seen = new Set(
    own.map((term) =>
      String(term ?? '')
        .trim()
        .toLowerCase(),
    ),
  );
  const out = [];
  for (const raw of merged) {
    const term = typeof raw === 'string' ? raw.trim() : '';
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

/**
 * Where each tracked entity (the brand and its competitors) lands in the
 * answer's mention order. Deterministic: earliest word-boundary occurrence
 * of each entity's name/domain in the URL-stripped answer text; an entity's
 * rank is 1 + the number of other mentioned entities named before it.
 *
 * @returns {{
 *   mentionPosition: number | null,
 *   mentionedEntityCount: number,
 *   competitorPositions: Map<string, number>,
 * }}
 *   mentionPosition — 1-based rank of the brand's first mention (1 = named
 *   first), null when the brand isn't mentioned at all.
 *   mentionedEntityCount — how many of the tracked entities the answer
 *   mentions; 0 marks "computed, nothing found", while NULL in the database
 *   means "not computed yet" (backfill marker).
 *   competitorPositions — competitor id → 1-based rank, only for
 *   competitors the answer actually mentions.
 */
export function computeMentionPosition(text, brand, competitors = []) {
  const cleanText = matchableText(text, brand, competitors);

  const entityFirstIndex = (names) => {
    let best = -1;
    for (const name of names) {
      const idx = firstOccurrenceIndex(cleanText, name);
      if (idx >= 0 && (best === -1 || idx < best)) best = idx;
    }
    return best;
  };

  const brandIndex = entityFirstIndex([...ownBrandNames(brand), ...(brand.domains || [])]);
  const mentionedCompetitors = (competitors || [])
    .map((comp) => ({
      id: comp.id,
      index: entityFirstIndex(competitorTerms(comp)),
    }))
    .filter((comp) => comp.index >= 0);

  const allIndexes = [
    ...mentionedCompetitors.map((comp) => comp.index),
    ...(brandIndex >= 0 ? [brandIndex] : []),
  ];
  const rankOf = (index) => allIndexes.filter((other) => other < index).length + 1;

  return {
    mentionPosition: brandIndex >= 0 ? rankOf(brandIndex) : null,
    mentionedEntityCount: allIndexes.length,
    competitorPositions: new Map(mentionedCompetitors.map((comp) => [comp.id, rankOf(comp.index)])),
  };
}

/**
 * Parse the AI response and compute visibility metrics for a brand.
 * Sentiment must be provided externally (from AI analysis).
 * @param {{ text: string, citations: Array<{ url: string, title: string, startIndex: number, endIndex: number }> }} response
 * @param {{ brandName: string, domains: string[], aliases?: string[] }} brand - aliases: its other names (00575), matched as its name, as is the name without a bracketed note
 * @param {'positive'|'neutral'|'negative'} sentiment - AI-analyzed sentiment
 * @param {Array<{ id: string, name: string, domain: string, aliases?: string[], aliasDomains?: string[] }>} [competitors] - Optional competitor list; aliases and aliasDomains are the names and domains merged into it (00543), matched as its own
 * @param {Map<string, { sentiment: string, reason?: string }> | null} [rivalSentiments] - How the answer's one analysis read each named competitor, by its id; their entries carry it
 * @returns {{ mentionCount: number, citationCount: number, citationPosition: number | null, sentiment: string, visibilityScore: number, competitorMentions: Array, mentionPosition: number | null, mentionedEntityCount: number, mentionPlace: string | null, mentionForms: string[] | null }}
 */
export function parseResponse(
  response,
  brand,
  sentiment = 'neutral',
  competitors = [],
  rivalSentiments = null,
) {
  const { text, citations } = response;
  const cleanText = matchableText(text, brand, competitors);

  // --- Brand mention count (on URL-stripped text to avoid double-counting) ---
  const ownRanges = nameRanges(cleanText, ownTerms(brand));
  const mentionCount = ownRanges.length;
  // --- Where in the answer a name first appears (#4241); never part of the score ---
  // The sources go first: their closing list is what tells a source card from prose.
  const body = withoutClosingLinks(withoutAnswerSources(stripEntityMarkup(text)));
  const placeAt = placeReader(matchableText(body, brand, competitors, text).trimEnd());

  // --- How it names each: in a list, a sentence or a table (#4242); not in the score either ---
  const formsOf = formReader(cleanText);

  // --- Brand citation count (hostname-based, see countOwnDomainCitations) ---
  const citationCount = countOwnDomainCitations(citations, brand.domains);
  // --- Where the brand's first source sits among the answer's (#3646) ---
  const citationPosition = ownCitationPosition(citations, brand.domains);

  // --- Visibility Score (0-100) ---
  const visibilityScore = computeVisibilityScore({
    mentionCount,
    citationCount,
    totalCitations: citations.length,
    sentiment,
  });

  // --- Mention order among brand + competitors (position signal) ---
  const { mentionPosition, mentionedEntityCount, competitorPositions } = computeMentionPosition(
    text,
    brand,
    competitors,
  );

  // --- Competitor mentions (on URL-stripped text) ---
  const competitorMentions = competitors.map((comp) => {
    const compRanges = nameRanges(cleanText, competitorTerms(comp));
    const compMentions = compRanges.length;

    // Same hostname rule as own citations and the Citations page: the old
    // substring check (url.includes(domain)) also matched the competitor's
    // domain inside another site's host, path or query string.
    let compCitations = 0;
    const compDomains = competitorDomains(comp);
    if (compDomains.length > 0) {
      const isCompetitorCitation = ownDomainMatcher(compDomains);
      for (const cite of citations) {
        if (isCompetitorCitation(cite?.url)) compCitations++;
      }
    }

    const compScore = computeVisibilityScore({
      mentionCount: compMentions,
      citationCount: compCitations,
      totalCitations: citations.length,
      sentiment: 'neutral',
    });

    return {
      competitor_id: comp.id,
      name: comp.name,
      domain: comp.domain || '',
      mention_count: compMentions,
      citation_count: compCitations,
      visibility_score: compScore,
      mention_position: competitorPositions.get(comp.id) ?? null,
      ...(compMentions > 0
        ? { mention_place: placeAt(compRanges[0][0]), mention_forms: formsOf(compRanges) }
        : {}),
      // How the answer treats the competitor, from the answer's one analysis
      // (analyzeAnswerSentimentAI); only on an entry it read.
      ...rivalSentimentFields(rivalSentiments?.get(comp.id), compMentions),
    };
  });

  return {
    mentionCount,
    citationCount,
    citationPosition,
    sentiment,
    visibilityScore,
    competitorMentions,
    mentionPosition,
    mentionedEntityCount,
    mentionPlace: placeAt(ownRanges[0]?.[0]),
    mentionForms: formsOf(ownRanges),
  };
}

/**
 * Compute a 0-100 visibility score based on multiple signals.
 */
function computeVisibilityScore({ mentionCount, citationCount, totalCitations, sentiment }) {
  let score = 0;

  // Mention component (max 40 pts): each mention = 10pts, capped at 4+
  score += Math.min(mentionCount * 10, 40);

  // Citation component (max 30 pts): each citation = 15pts, capped at 2+
  score += Math.min(citationCount * 15, 30);

  // Citation ratio bonus (max 15 pts): brand citations / total citations
  if (totalCitations > 0) {
    score += Math.round((citationCount / totalCitations) * 15);
  }

  // Sentiment bonus (max 15 pts)
  score += sentimentBonus(sentiment, mentionCount);

  return Math.min(score, 100);
}

/**
 * The part of an answer's visibility score its sentiment adds: 15 when
 * positive, 7 when neutral and the brand is named, 0 otherwise. The database
 * keeps the same rule for a person's correction (sentiment_visibility_bonus,
 * 00160).
 */
export function sentimentBonus(sentiment, mentionCount) {
  if (sentiment === 'positive') return 15;
  if (sentiment === 'neutral' && mentionCount > 0) return 7;
  return 0;
}

/**
 * A stored visibility score with its sentiment bonus swapped from `from` to
 * `to`, as a correction swaps it (00160). Exact: the other parts add up to at
 * most 85, so the cap of 100 never cut the bonus.
 */
export function rescoreForSentiment(visibilityScore, mentionCount, from, to) {
  const score =
    (visibilityScore ?? 0) - sentimentBonus(from, mentionCount) + sentimentBonus(to, mentionCount);
  return Math.max(0, Math.min(100, score));
}
