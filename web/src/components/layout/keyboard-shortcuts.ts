/** What a dashboard shortcut does; `g` is the first key of `g` then `p` or `c`. */
export type GlobalShortcut = 'help' | 'search' | 'prompts' | 'citations' | 'g';

/** How long after `g` its second key still counts. */
export const G_WAIT_MS = 1000;

/** Whether keys pressed here are text for an input, a textarea, a select or the editor. */
function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(
      'input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])',
    ) !== null
  );
}

/** Which dashboard shortcut a key press is, or null. Chat's own keys are in chat-shortcuts.tsx. */
export function globalShortcutOf(
  event: Pick<
    KeyboardEvent,
    | 'key'
    | 'ctrlKey'
    | 'metaKey'
    | 'altKey'
    | 'repeat'
    | 'isComposing'
    | 'defaultPrevented'
    | 'target'
  >,
  afterG: boolean,
): GlobalShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.repeat || event.isComposing || event.defaultPrevented) return null;
  if (isTyping(event.target)) return null;
  const key = event.key.toLowerCase();
  if (afterG && key === 'p') return 'prompts';
  if (afterG && key === 'c') return 'citations';
  if (key === 'g') return 'g';
  if (key === '?') return 'help';
  if (key === '/') return 'search';
  return null;
}
