/**
 * What a platform's page leaves in an answer's text that isn't the answer:
 *
 * - Google AI Mode: the marks a screen reader hears around a highlighted
 *   passage ("[Highlight start]", "[Highlight end]"), the notice on where the
 *   location came from, and buttons ("Show allShow less");
 * - ChatGPT: links to its own search results ("[Flats](turn12search3)"),
 *   which open nothing. One gets its page's address when a source of the
 *   answer has exactly its words as the title; the rest keep their words.
 *
 * Every other word stays as the platform wrote it. New answers are cleaned
 * before they're saved, older ones when they're read. Mirrors
 * server/src/lib/answer-text.js: keep the two in sync.
 */
import { stripEntityMarkup } from '@/lib/entity-markup';

/** Google writes these in the answer's language: only wordings seen in answers are here. */
const HIGHLIGHT_MARK = /[ \t]*\[(?:Highlight (?:start|end)|Vurgu (?:başlangıcı|sonu))\][ \t]*/g;

/** Lines of the page around the answer, whole. */
const PAGE_LINE =
  /^[ \t]*(?:Show (?:all|more)Show less|Tümünü göster(?:Daha az göster)?|Haritayı genişlet|KonumunuzDaha fazla bilgi|Cihazınızdan|Google, artık telefonunuzdan veya bilgisayarınızdan gönderilen son konumu kullanıyor\.[^\n]*)[ \t]*$\n*/gm;

/** Only AI Mode's texts end their paragraphs with source chips and close with a list of sources. */
const fromAiMode = (text: string) => text.includes('\u2060') || text.includes('# Sources');

/** A link to ChatGPT's own search results; group 1 is its words. */
const INNER_LINK = /\[((?:\\.|[^\]\\\n])*)\]\((?:turn\d+[a-z]+\d+)+\)/g;

const titleKey = (title: string) =>
  title
    .replace(/\\(?=[^\p{L}\p{N}\s])|[*_`]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** The answer's text as its reader should see it. `sources` are the answer's own. */
export function cleanAnswerText(
  text: string,
  sources: ReadonlyArray<{ url?: string | null; title?: string | null }> = [],
): string {
  let clean = stripEntityMarkup(text);
  if (!clean) return clean;
  clean = clean.replace(HIGHLIGHT_MARK, (mark, at: number, whole: string) => {
    const before = whole[at - 1] ?? '\n';
    const after = whole[at + mark.length] ?? '\n';
    return /\s/.test(before) || /[\s.,;:!?)\u2060]/.test(after) ? '' : ' ';
  });
  if (fromAiMode(clean)) clean = clean.replace(PAGE_LINE, '');
  if (!clean.includes('](turn')) return clean;

  /** Each title's address; null when two pages share the title. */
  const pages = new Map<string, string | null>();
  for (const { title, url } of sources) {
    const key = titleKey(title ?? '');
    if (!key || !url || !/^https?:\/\/[^\s()<>]+$/.test(url)) continue;
    pages.set(key, pages.has(key) && pages.get(key) !== url ? null : url);
  }
  return clean.replace(INNER_LINK, (_, words: string) => {
    const url = pages.get(titleKey(words));
    return url ? `[${words}](${url})` : words;
  });
}
