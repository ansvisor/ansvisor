import { MAX_PROMPT_LENGTH, promptKey } from '@/lib/prompt-import';

/** The most questions added at once: the import's own limit for one call (actions/prompt.ts). */
export const MAX_QUESTIONS = 500;

export interface OwnQuestions {
  /** To be added, each once, in the order written. */
  texts: string[];
  /** Lines left out as the brand tracks them already, or they were written twice. */
  known: number;
  tooLong: number;
  /** Lines past the most that are added at once. */
  over: number;
}

/** What was written in the box, a question a line, against the prompts tracked already. */
export function readQuestions(written: string, tracked: readonly string[]): OwnQuestions {
  const seen = new Set(tracked.map(promptKey));
  const read: OwnQuestions = { texts: [], known: 0, tooLong: 0, over: 0 };
  for (const line of written.split(/\r?\n/)) {
    // A list pasted from a document keeps its marks.
    const text = line
      .replace(/^\s*(?:[-*•–]|\d{1,3}[.)])\s+/, '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!text) continue;
    const key = promptKey(text);
    if (seen.has(key)) read.known += 1;
    else if (text.length > MAX_PROMPT_LENGTH) read.tooLong += 1;
    else if (read.texts.length >= MAX_QUESTIONS) read.over += 1;
    else read.texts.push(text);
    seen.add(key);
  }
  return read;
}
