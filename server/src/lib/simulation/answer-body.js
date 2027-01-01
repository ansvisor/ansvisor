import { createHash } from 'crypto';
import { withoutClosingLinks } from '../answer-place.js';
import { withoutAnswerSources } from '../answer-sources.js';
import { cleanAnswerText } from '../answer-text.js';
import {
  brandMentionRanges,
  competitorMentionRanges,
  extractHostname,
} from '../response-parser.js';

/**
 * A real AI answer made ready for the customer simulation's reader: its links
 * noted and taken out, and the brand and its tracked competitors under code
 * names ("Brand A"), so the model can't favour a name it knows or see whose
 * simulation it is.
 */

/** The most of an answer the model reads. */
const MAX_CHARS = 40_000;

const LINK = /!?\[((?:\\.|[^\]\\\n])*)\]\((https?:\/\/[^\s)]+)[^)]*\)|https?:\/\/[^\s<>()]+/g;

/**
 * The text with each link as its words (a bare address as its site), and
 * where each stands: `{ start, end, host }`.
 */
export function withoutLinks(text) {
  const links = [];
  let out = '';
  let at = 0;
  for (const match of text.matchAll(LINK)) {
    out += text.slice(at, match.index);
    const host = extractHostname(match[2] ?? match[0]) ?? '';
    const words = match[2] ? match[1] : host;
    links.push({ start: out.length, end: out.length + words.length, host });
    out += words;
    at = match.index + match[0].length;
  }
  return { text: out + text.slice(at), links };
}

/**
 * Without Markdown's bold and italics: "_Acme_" is Acme. An underscore inside
 * a word stays. Special hyphens and spaces become the plain ones names have.
 */
export const plainText = (text) =>
  text
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[*`]+/g, '')
    .replace(/(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '');

/** A, B … Z, AA, AB … */
const letters = (i) =>
  (i < 26 ? '' : letters(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** The words alone: an answer spaced otherwise says the same. */
const wordsOf = (text) => text.toLowerCase().replace(/\s+/g, ' ').trim();

const sha = (text) => createHash('sha256').update(text).digest('hex');

/** The entities in an order that follows the answer's own hash: no brand is always "Brand A". */
const shuffled = (entities, salt) =>
  [...entities]
    .map((e) => ({ e, key: sha(`${salt}\n${e.id}`) }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ e }) => e);

/** Whether an address is one of these sites, or under one. */
export const onSite = (host, domains) =>
  domains.map(extractHostname).some((d) => d && (host === d || host.endsWith(`.${d}`)));

/**
 * @param {{ response: string, citations?: Array<{ url?: string, title?: string }> }} result
 * @param {{ id: string, brandName: string, aliases?: string[], domains?: string[] }} brand
 * @param {Array<{ id: string, name: string, domain?: string, aliases?: string[], aliasDomains?: string[] }>} competitors
 */
export function prepareAnswer(result, brand, competitors) {
  const cleaned = cleanAnswerText(result.response ?? '', result.citations ?? []);
  const body = plainText(withoutClosingLinks(withoutAnswerSources(cleaned)));
  const { text: whole, links } = withoutLinks(body);
  const text = whole.slice(0, MAX_CHARS);

  const entities = [
    {
      id: brand.id,
      name: brand.brandName,
      own: true,
      domains: brand.domains ?? [],
      ranges: brandMentionRanges(text, brand, competitors),
    },
    ...competitors.map((c) => ({
      id: c.id,
      name: c.name,
      own: false,
      domains: [c.domain, ...(c.aliasDomains ?? [])].filter(Boolean),
      ranges: competitorMentionRanges(text, c),
    })),
  ].filter((e) => e.ranges.length);

  // "Brand A" in the answer's own words would read as a code.
  const word = /\bBrand [A-Z]{1,2}\b/.test(text) ? 'Company' : 'Brand';
  const codes = new Map();
  shuffled(entities, sha(wordsOf(text))).forEach((e, i) => codes.set(`${word} ${letters(i)}`, e));

  const spots = [...codes]
    .flatMap(([code, e]) => e.ranges.map(([start, end]) => ({ code, start, end })))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let masked = '';
  let at = 0;
  for (const { code, start, end } of spots) {
    if (start < at) continue;
    masked += text.slice(at, start) + code;
    at = end;
  }
  masked += text.slice(at);

  return { text, masked, codes, links, word };
}

/**
 * Where a brand stands in the answer: how far in it is first named (0-1), and
 * whether a link goes with it. For one with a site, a link to that site; for
 * one without, a link on its name.
 */
export function placeOf({ text, links }, { ranges, domains }) {
  const named = ([start, end]) => links.some((l) => l.start < end && start < l.end);
  return {
    from: Math.min(1, ranges[0][0] / Math.max(1, text.length)),
    link: domains.length ? links.some((l) => onSite(l.host, domains)) : ranges.some(named),
  };
}

/** A masked passage in the answer's own names. */
export function unmask(passage, { codes, word }) {
  return passage.replace(
    new RegExp(`\\b${word} [A-Z]{1,2}\\b`, 'g'),
    (code) => codes.get(code)?.name ?? code,
  );
}

const needsKey = (needs) =>
  needs.map((n) => [n.id, n.label, n.kind ?? null, n.currency ?? null, n.period ?? null]);

/** What an answer is read for and by whom, without the answer: how its reading's key starts. */
export const basisOf = ({ version, question, needs }) =>
  sha(JSON.stringify([version, question.trim(), needsKey(needs)])).slice(0, 16);

/**
 * What makes a reading: the question, what the answer says, whose brands are
 * looked for and which needs. The same fingerprint means the same reading, so
 * no model is asked again. A version sets a changed reader's apart.
 */
export function fingerprintOf({ version, question, prepared, needs }) {
  const { text, codes, links } = prepared;
  const answer = sha(
    JSON.stringify([
      version,
      question.trim(),
      wordsOf(text),
      [...codes].map(([code, e]) => [code, e.id, placeOf(prepared, e).link]),
      links.length,
      needsKey(needs),
    ]),
  ).slice(0, 32);
  return `${basisOf({ version, question, needs })}.${answer}`;
}
