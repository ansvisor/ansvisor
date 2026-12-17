/**
 * The prompt page's AI answers (Platform Results), reached straight from a
 * Tracked Prompts row or the positions panel: the page scrolls to the section
 * with this id when the address ends in its hash.
 */
export const PROMPT_ANSWERS_ANCHOR = 'ai-answers';

/** The query parameter naming the answer to open on the prompt page. */
export const PROMPT_ANSWER_PARAM = 'answer';

/**
 * `/dashboard/prompts/{id}#ai-answers`: the prompt page, opened on its AI
 * answers. With an answer's id, that answer is open there too.
 */
export function promptAnswersHref(promptId: string, answerId?: string | null): string {
  const query = answerId ? `?${PROMPT_ANSWER_PARAM}=${encodeURIComponent(answerId)}` : '';
  return `/dashboard/prompts/${promptId}${query}#${PROMPT_ANSWERS_ANCHOR}`;
}
