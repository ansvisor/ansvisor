/**
 * Which words of a prompt a Google keyword is made of: the rule the server
 * keeps a prompt's own keywords by (server/src/lib/intent-extraction.js,
 * usesPromptWords), so the Demand card marks the same words in the prompt.
 */

/** Lowercase, accents and punctuation off, so words compare as people read them. */
export function plainWords(text: string): string {
  return String(text)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Scripts written without spaces between words: a word is found inside the text. */
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** Two forms of one word: "platform" and "platforms", "hosting" and "hosted". */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  let common = 0;
  while (common < shorter && a[common] === b[common]) common += 1;
  return common >= 4 && common >= shorter - 3;
}

/** Whether every word of `keyword` is in the prompt, as a word or another form of it. */
export function usesPromptWords(promptText: string, keyword: string): boolean {
  const prompt = plainWords(promptText);
  const words = prompt.split(' ').filter(Boolean);
  const tokens = plainWords(keyword).split(' ').filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.every(
    (token) =>
      words.some((word) => sameWord(token, word)) ||
      (SPACELESS.test(token) && prompt.replace(/ /g, '').includes(token)),
  );
}

/** One keyword however Google spelled it: "Open-Source AEO" and "open source aeo". */
export function keywordKey(keyword: string): string {
  return plainWords(keyword);
}

/**
 * The parts of `prompt` that `keywords` are made of, as [start, end) ranges
 * in order, for the Demand card to mark: a word of the prompt that is a
 * keyword's word or another form of it, and a keyword's word found inside a
 * script written without spaces.
 */
export function promptWordRanges(prompt: string, keywords: readonly string[]): [number, number][] {
  const tokens = [...new Set(keywords.flatMap((k) => plainWords(k).split(' ')).filter(Boolean))];
  if (tokens.length === 0) return [];
  const ranges: [number, number][] = [];
  for (const match of prompt.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const word = plainWords(match[0]);
    if (word && !SPACELESS.test(word) && tokens.some((token) => sameWord(token, word))) {
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  // A script without spaces is found as written: its marks (ジ's dakuten)
  // stay, so the place found is the prompt's own.
  const lower = prompt.toLowerCase();
  const written = keywords.flatMap((k) => k.toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u));
  for (const token of new Set(written)) {
    if (!token || !SPACELESS.test(token)) continue;
    for (let at = lower.indexOf(token); at !== -1; at = lower.indexOf(token, at + token.length)) {
      ranges.push([at, at + token.length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [start, end] of ranges) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
