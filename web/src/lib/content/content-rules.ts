import { z } from 'zod';
import { normalizeDomain } from '@/lib/citations/classify';

/**
 * A brand's content rules (brands.content_rules): words and phrases it never
 * uses, and the domains agents may and may not use as link sources. Plain
 * module: shared by the settings action, the card, Chat's instructions and
 * its draft check.
 */

export type ContentRules = {
  bannedPhrases: string[];
  blockedDomains: string[];
  allowedDomains: string[];
  onlyAllowedDomains: boolean;
  /** Brand standards: short instructions to follow (prompt-only, never checked after). */
  always: string[];
  /** Short instructions on what never to do; a plain term here is also checked like a banned phrase. */
  never: string[];
  /** Tone and style, free text (prompt-only). */
  voice: string;
  /** The brand's own terms and product names to prefer. */
  signatureTerms: string[];
};

export const NO_CONTENT_RULES: ContentRules = {
  bannedPhrases: [],
  blockedDomains: [],
  allowedDomains: [],
  onlyAllowedDomains: false,
  always: [],
  never: [],
  voice: '',
  signatureTerms: [],
};

export const MAX_RULE_ITEMS = 200;
export const MAX_PHRASE_LENGTH = 100;
export const MAX_STANDARD_ITEMS = 30;
export const MAX_STANDARD_LENGTH = 200;
export const MAX_VOICE_LENGTH = 600;

const standardItems = z.array(z.string().trim().max(MAX_STANDARD_LENGTH)).transform((l) => {
  const seen = new Set<string>();
  return l
    .map((x) => x.replace(/\s+/g, ' '))
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
});
const standardsSchema = z.object({
  always: standardItems,
  never: standardItems,
  voice: z.string().trim().max(MAX_VOICE_LENGTH),
  signatureTerms: standardItems,
});
const DOMAIN_RE =
  /^(?=.{4,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

export type RulesError = 'invalid' | 'too_many' | 'too_many_standards';

const strings = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : null;

/** A list of domains as the app keeps them (no scheme, www or path), each once; null when one isn't a domain. */
function domainList(v: unknown): string[] | null {
  const list = strings(v);
  if (!list) return null;
  const out = new Set<string>();
  for (const raw of list) {
    if (!raw.trim()) continue;
    const domain = normalizeDomain(raw);
    if (!DOMAIN_RE.test(domain)) return null;
    out.add(domain);
  }
  return [...out];
}

/** The rules a person sent, cleaned and checked; an error otherwise. */
export function cleanContentRules(input: unknown): { rules: ContentRules } | { error: RulesError } {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const phrases = strings(v.bannedPhrases);
  const blocked = domainList(v.blockedDomains);
  const allowed = domainList(v.allowedDomains);
  if (!phrases || !blocked || !allowed || typeof v.onlyAllowedDomains !== 'boolean') {
    return { error: 'invalid' };
  }
  const seen = new Set<string>();
  const bannedPhrases: string[] = [];
  for (const p of phrases) {
    const phrase = p.trim().replace(/\s+/g, ' ');
    if (!phrase || seen.has(phrase.toLowerCase())) continue;
    if (phrase.length > MAX_PHRASE_LENGTH) return { error: 'invalid' };
    seen.add(phrase.toLowerCase());
    bannedPhrases.push(phrase);
  }
  if ([bannedPhrases, blocked, allowed].some((l) => l.length > MAX_RULE_ITEMS)) {
    return { error: 'too_many' };
  }
  const standards = standardsSchema.safeParse({
    always: v.always ?? [],
    never: v.never ?? [],
    voice: v.voice ?? '',
    signatureTerms: v.signatureTerms ?? [],
  });
  if (!standards.success) return { error: 'invalid' };
  const { always, never, signatureTerms } = standards.data;
  if ([always, never, signatureTerms].some((l) => l.length > MAX_STANDARD_ITEMS)) {
    return { error: 'too_many_standards' };
  }
  return {
    rules: {
      bannedPhrases,
      blockedDomains: blocked,
      allowedDomains: allowed,
      onlyAllowedDomains: v.onlyAllowedDomains,
      always,
      never,
      voice: standards.data.voice,
      signatureTerms,
    },
  };
}

/** What is stored, as rules: anything unreadable is no rules. */
export function contentRulesOf(stored: unknown): ContentRules {
  const cleaned = cleanContentRules({ ...NO_CONTENT_RULES, ...(stored as object) });
  return 'rules' in cleaned ? cleaned.rules : NO_CONTENT_RULES;
}

const INSTRUCTION_START = /^(never|don'?t|do not|avoid|no|not|without|stop)\b/i;

/** A "never" item the check can look for: a word, a name or a short phrase, not an instruction. Same as server/src/lib/content-rules.js. */
export const isPlainTerm = (item: string): boolean =>
  item.length <= 40 && item.split(/\s+/).length <= 3 && !INSTRUCTION_START.test(item);

/** What a draft is checked for: the banned phrases and the plain "never" terms, each once. */
export const blockedPhrasesOf = (rules: ContentRules): string[] => [
  ...new Set([...rules.bannedPhrases, ...rules.never.filter(isPlainTerm)]),
];

/** The brand's rules as Chat's instructions say them; '' when it has none. */
export function contentRulesBlock(rules: ContentRules | undefined): string {
  if (!rules) return '';
  const lines: string[] = [];
  if (rules.bannedPhrases.length > 0) {
    lines.push(
      `Banned phrases: never write these in anything for this brand, in any case: ${rules.bannedPhrases.map((p) => `"${p}"`).join(', ')}. A draft that has one is not saved.`,
    );
  }
  if (rules.blockedDomains.length > 0) {
    lines.push(`Blocked sources: never suggest or cite: ${rules.blockedDomains.join(', ')}.`);
  }
  if (rules.allowedDomains.length > 0) {
    lines.push(
      rules.onlyAllowedDomains
        ? `Sources: cite and suggest only these domains and the brand's own site: ${rules.allowedDomains.join(', ')}.`
        : `Preferred sources: prefer these domains: ${rules.allowedDomains.join(', ')}.`,
    );
  }
  if (rules.voice) lines.push(`Voice and style: ${rules.voice}`);
  if (rules.always.length > 0) {
    lines.push(`Always:\n${rules.always.map((t) => `- ${t}`).join('\n')}`);
  }
  if (rules.never.length > 0) {
    lines.push(
      `Never:\n${rules.never.map((t) => `- ${t}`).join('\n')}\nA plain term here is checked like a banned phrase.`,
    );
  }
  if (rules.signatureTerms.length > 0) {
    lines.push(
      `The brand's own terms and product names, written exactly like this and preferred to generic words: ${rules.signatureTerms.map((t) => `"${t}"`).join(', ')}.`,
    );
  }
  return lines.length > 0
    ? `This brand's content rules and standards (nothing written may go outside them):\n${lines.join('\n')}`
    : '';
}
