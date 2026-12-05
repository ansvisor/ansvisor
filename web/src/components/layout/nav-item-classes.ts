/**
 * The page you're on in a menu (owner, 5 Dec 2026): the light theme's cream,
 * as on the buttons, with a thin gold edge at its start, like a selected
 * table row. Never grey, and never the same as a hover. Dark mode keeps its
 * light tint.
 */
export const NAV_ACTIVE_FILL =
  'bg-sidebar-accent text-foreground dark:bg-primary/10 dark:text-primary';

export const NAV_ACTIVE = `${NAV_ACTIVE_FILL} shadow-[inset_2px_0_0_var(--gold)]`;

/** A hover is a lighter cream than the page you're on, so the two never mix. */
export const NAV_HOVER =
  'hover:bg-sidebar-accent/55 hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent';
