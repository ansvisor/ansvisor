import supabaseAdmin from '../config/supabase.js';
import { ownDomainMatcher } from './response-parser.js';

/**
 * A brand's source rules (brands.content_rules): domains never suggested as
 * link sources or cited, and the allowed ones. The web app validates what it
 * saves; this reads it defensively.
 */

export const NO_RULES = { blockedDomains: [], allowedDomains: [], onlyAllowedDomains: false };

const list = (value) =>
  Array.isArray(value) ? value.filter((d) => typeof d === 'string' && d.trim()) : [];

/** The stored value as rules; anything unreadable is no rules. Pure. */
export function sourceRulesOf(value) {
  if (!value || typeof value !== 'object') return NO_RULES;
  return {
    blockedDomains: list(value.blockedDomains),
    allowedDomains: list(value.allowedDomains),
    onlyAllowedDomains: value.onlyAllowedDomains === true,
  };
}

/** The brand's source rules; no rules when unset or unreadable (a failed read never blocks a run). */
export async function readSourceRules(brandId) {
  try {
    const { data } = await supabaseAdmin
      .from('brands')
      .select('content_rules')
      .eq('id', brandId)
      .maybeSingle();
    return sourceRulesOf(data?.content_rules);
  } catch {
    return NO_RULES;
  }
}

/**
 * Whether a source may be suggested or cited: never a blocked domain (its
 * subdomains too); with "only these" on, only an allowed domain or the
 * brand's own. Same host rule as the own-domain match. Pure.
 */
export function sourceAllowed(rules, ownDomains = []) {
  const blocked = ownDomainMatcher(rules.blockedDomains);
  const only = rules.onlyAllowedDomains
    ? ownDomainMatcher([...rules.allowedDomains, ...ownDomains])
    : null;
  return (url) => !blocked(url) && (only ? only(url) : true);
}

/** In "prefer" mode (the switch off): the allowed domains to name to the agent; none when "only" is on. */
export const preferredDomains = (rules) => (rules.onlyAllowedDomains ? [] : rules.allowedDomains);

/** Limits the web app enforces when it saves (web/src/lib/content/content-rules.ts). */
export const STANDARDS_LIMITS = { items: 30, itemLength: 200, voiceLength: 600 };

const clip = (text, max) => text.trim().replace(/\s+/g, ' ').slice(0, max);

/**
 * The brand's standards as stored: always / never (short instructions), voice
 * (tone and style) and signature terms. Read defensively; nothing readable is
 * none. Pure.
 */
export function standardsOf(value) {
  const v = value && typeof value === 'object' ? value : {};
  const items = (x) =>
    list(x)
      .map((t) => clip(t, STANDARDS_LIMITS.itemLength))
      .slice(0, STANDARDS_LIMITS.items);
  return {
    always: items(v.always),
    never: items(v.never),
    voice: typeof v.voice === 'string' ? clip(v.voice, STANDARDS_LIMITS.voiceLength) : '',
    signatureTerms: items(v.signatureTerms),
  };
}

const INSTRUCTION_START = /^(never|don'?t|do not|avoid|no|not|without|stop)\b/i;

/**
 * Whether a "never" item is a plain term (a word, a name, a short phrase) the
 * check can look for, not an instruction such as "Never name other brands".
 * Pure.
 */
export const isPlainTerm = (item) =>
  item.length <= 40 && item.split(/\s+/).length <= 3 && !INSTRUCTION_START.test(item);

/** The "never" items that are plain terms: found in a text like banned phrases. Pure. */
export const neverTermsOf = (value) => standardsOf(value).never.filter(isPlainTerm);

/**
 * The brand's standards as one prompt block, for the brief, the writer and the
 * agent; '' when it has none. "Always" and "voice" are prompt-only (nothing
 * checks them after); "never" plain terms are also checked (neverTermsOf).
 * Pure.
 */
export function standardsBlock(value) {
  const s = standardsOf(value);
  const lines = [];
  if (s.voice) lines.push(`Voice and style: ${s.voice}`);
  if (s.always.length) lines.push(`Always:\n${s.always.map((t) => `- ${t}`).join('\n')}`);
  if (s.never.length) lines.push(`Never:\n${s.never.map((t) => `- ${t}`).join('\n')}`);
  if (s.signatureTerms.length) {
    lines.push(
      `The brand's own terms and product names, written exactly like this and preferred to generic words: ${s.signatureTerms.map((t) => `"${t}"`).join(', ')}.`,
    );
  }
  return lines.length
    ? `The brand's standards. They outrank the writer's own preferences, and nothing written may go outside them:\n${lines.join('\n')}`
    : '';
}

/** The brand's banned phrases as stored, cleaned like the others, with its plain "never" terms; none when unreadable. Pure. */
export const bannedPhrasesOf = (value) =>
  value && typeof value === 'object'
    ? [...new Set([...list(value.bannedPhrases).map((p) => p.trim()), ...neverTermsOf(value)])]
    : [];

/**
 * The brand's banned phrases (with its plain "never" terms) and its standards
 * block, in one read; none when unset or unread (never blocks a run).
 */
export async function readBrandStandards(brandId) {
  try {
    const { data } = await supabaseAdmin
      .from('brands')
      .select('content_rules')
      .eq('id', brandId)
      .maybeSingle();
    return {
      bannedPhrases: bannedPhrasesOf(data?.content_rules),
      block: standardsBlock(data?.content_rules),
    };
  } catch {
    return { bannedPhrases: [], block: '' };
  }
}

/** The brand's banned phrases for the writer's prompt; none when unset or unread (never blocks a run). */
export async function readBannedPhrases(brandId) {
  return (await readBrandStandards(brandId)).bannedPhrases;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const textOf = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');

/**
 * The banned phrases found in the texts (html is fine), each once, as the
 * brand wrote it. A whole word or phrase, in any case: "cheap" isn't in
 * "cheaper". Same as web/src/lib/chat/banned-phrases.ts. Pure.
 */
export function bannedPhrasesIn(texts, phrases) {
  const text = texts
    .filter(Boolean)
    .map((t) => textOf(t))
    .join('\n');
  const found = [];
  for (const phrase of phrases) {
    const words = phrase.trim().split(/\s+/).filter(Boolean).map(escapeRe);
    if (words.length === 0 || found.includes(phrase)) continue;
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${words.join('\\s+')}(?![\\p{L}\\p{N}])`, 'iu');
    if (re.test(text)) found.push(phrase);
  }
  return found;
}
