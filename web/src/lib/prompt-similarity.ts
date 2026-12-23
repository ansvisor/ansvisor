/**
 * Lightweight, zero-dependency near-duplicate detection for prompts (#3626).
 *
 * Normalises punctuation, case, possessives, spaces, common English filler
 * words, and simple ASCII plurals; adds character bigrams for CJK scripts so
 * prompts without spaces still compare usefully. Uses an inverted token index
 * so checking against a few thousand existing prompts stays fast.
 */

import { promptKey } from '@/lib/prompt-import';

/** Default token-set Jaccard score at or above which two prompts warn. */
export const NEAR_DUPLICATE_THRESHOLD = 0.75;

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'at',
  'by',
  'for',
  'in',
  'is',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const ASCII_WORD_REGEX = /^[a-z]+$/;

function stemSimplePlural(token: string): string {
  if (!ASCII_WORD_REGEX.test(token) || token.length < 4) return token;
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 4 && /(?:ches|shes|sses|xes|zes)$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s') && !/(?:ss|us|is)$/.test(token)) {
    return token.slice(0, -1);
  }
  return token;
}

/** Normalise a prompt for comparison across case, punctuation, possessives, and spaces. */
export function normalizePromptText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Split a normalised prompt into stemmed comparison tokens (with CJK bigrams). */
export function tokenizePrompt(text: string): string[] {
  const normalized = normalizePromptText(text);
  if (!normalized) return [];

  const rawTokens = normalized.split(' ');
  const filtered = rawTokens.filter((token) => !STOP_WORDS.has(token));
  const base = filtered.length > 0 ? filtered : rawTokens;

  const out: string[] = [];
  for (const token of base) {
    if (CJK_REGEX.test(token) && token.length >= 2) {
      for (let i = 0; i < token.length - 1; i++) {
        out.push(token.slice(i, i + 2));
      }
    } else {
      out.push(stemSimplePlural(token));
    }
  }
  return out;
}

function tokenSet(text: string): Set<string> {
  return new Set(tokenizePrompt(text));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let intersection = 0;
  for (const token of small) {
    if (large.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** Token-set Jaccard similarity between two prompts, in [0, 1]. */
export function promptSimilarity(a: string, b: string): number {
  return jaccard(tokenSet(a), tokenSet(b));
}

export interface NearDuplicateMatch {
  text: string;
  score: number;
}

interface IndexedPrompt {
  text: string;
  exactKey: string;
  tokens: Set<string>;
}

export interface PromptSimilarityIndex {
  /** Return the highest-scoring near-duplicate (ignoring exact promptKey matches), or null. */
  findMatch: (text: string) => NearDuplicateMatch | null;
  /** Add a prompt to the index so subsequent checks compare against it as well. */
  add: (text: string) => void;
}

/**
 * Inverted-index matcher for checking candidate prompts against thousands of
 * existing (and staged/batch) prompts without quadratic scans.
 */
export function createPromptSimilarityIndex(
  texts: readonly string[],
  threshold: number = NEAR_DUPLICATE_THRESHOLD,
): PromptSimilarityIndex {
  const entries: IndexedPrompt[] = [];
  const postings = new Map<string, number[]>();

  const add = (text: string) => {
    const trimmed = text.trim().replace(/\s+/g, ' ');
    if (!trimmed) return;
    const tokens = tokenSet(trimmed);
    if (tokens.size === 0) return;
    const idx = entries.length;
    entries.push({ text: trimmed, exactKey: promptKey(trimmed), tokens });
    for (const token of tokens) {
      let list = postings.get(token);
      if (!list) {
        list = [];
        postings.set(token, list);
      }
      list.push(idx);
    }
  };

  for (const text of texts) add(text);

  const findMatch = (text: string): NearDuplicateMatch | null => {
    const tokens = tokenSet(text);
    const qSize = tokens.size;
    if (qSize === 0) return null;
    const exactKey = promptKey(text);

    // Exact prefix filtering: any candidate reaching Jaccard >= threshold must
    // match at least ceil(threshold * qSize) query tokens, so it must appear in
    // at least one of the rarest (qSize - minOverlap + 1) posting lists.
    const minOverlap = Math.max(1, Math.ceil(threshold * qSize));
    const prefixLen = qSize - minOverlap + 1;
    const sorted = [...tokens]
      .map((token) => ({ token, list: postings.get(token) }))
      .filter((entry): entry is { token: string; list: number[] } => entry.list !== undefined)
      .sort((a, b) => a.list.length - b.list.length);

    if (sorted.length < minOverlap) return null;

    const candidates = new Set<number>();
    const scanCount = Math.min(prefixLen, sorted.length);
    for (let i = 0; i < scanCount; i++) {
      for (const idx of sorted[i].list) {
        candidates.add(idx);
      }
    }

    let best: NearDuplicateMatch | null = null;
    for (const idx of candidates) {
      const candidate = entries[idx];
      if (!candidate || candidate.exactKey === exactKey) continue;
      // Fast size-bound prune before intersecting token sets.
      const cSize = candidate.tokens.size;
      if (Math.min(qSize, cSize) / Math.max(qSize, cSize) < threshold) continue;
      const score = jaccard(tokens, candidate.tokens);
      if (score >= threshold && (!best || score > best.score)) {
        best = { text: candidate.text, score };
      }
    }
    return best;
  };

  return { findMatch, add };
}
