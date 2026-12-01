import { browserStorage } from '@/lib/traffic-range';

/**
 * How the Tracked Prompts table shows a prompt's text: Full text wraps it
 * onto as many lines as it needs, so it reads without a hover; Compact cuts
 * it at two lines, for a shorter table. Full text is the default.
 */
export const PROMPT_TEXT_VIEWS = ['full', 'compact'] as const;
export type PromptTextView = (typeof PROMPT_TEXT_VIEWS)[number];
export const DEFAULT_PROMPT_TEXT_VIEW: PromptTextView = 'full';

/** localStorage: the choice last made, kept per browser like the app's other view settings. */
export const PROMPT_TEXT_VIEW_KEY = 'aeo:prompts-text-view';

/** The remembered choice, or Full text when nothing (readable) is stored. */
export function readPromptTextView(
  storage: Pick<Storage, 'getItem'> | null | undefined = browserStorage(),
): PromptTextView {
  try {
    const raw = storage?.getItem(PROMPT_TEXT_VIEW_KEY);
    return PROMPT_TEXT_VIEWS.includes(raw as PromptTextView)
      ? (raw as PromptTextView)
      : DEFAULT_PROMPT_TEXT_VIEW;
  } catch {
    return DEFAULT_PROMPT_TEXT_VIEW;
  }
}

export function writePromptTextView(
  view: PromptTextView,
  storage: Pick<Storage, 'setItem'> | null | undefined = browserStorage(),
): void {
  try {
    storage?.setItem(PROMPT_TEXT_VIEW_KEY, view);
  } catch {
    // Storage full or blocked: the table still switches, it just won't remember.
  }
}
