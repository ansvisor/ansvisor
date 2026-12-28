/**
 * A menu's page you're on, lifted off the menu like a white card
 * (owner, 6 Dec 2026): a soft shadow, no gold edge and no dot, so it never
 * reads as one of the menu's dots. Light mode only; dark mode has no shadow.
 */
export const MENU_LIFT =
  'bg-card shadow-[0_0_0_1px_rgb(28_26_23/6%),0_1px_2px_rgb(28_26_23/8%),0_2px_8px_rgb(28_26_23/6%)] dark:shadow-none';

/** Chat's menu rows (Home, a chat): the same lifted card; dark mode keeps its fill. */
export const MENU_ACTIVE_ROW = `${MENU_LIFT} hover:bg-card dark:bg-sidebar-accent dark:hover:bg-sidebar-accent`;

/**
 * The page you're on in a menu: the lifted white card, its label semibold
 * and its icon gold. Never grey, and never the same as a hover. Dark mode
 * keeps its light tint.
 */
export const NAV_ACTIVE_FILL = `${MENU_LIFT} font-semibold text-foreground [&_svg]:text-gold-foreground dark:bg-primary/10 dark:font-medium dark:text-primary dark:[&_svg]:text-current`;

export const NAV_ACTIVE = NAV_ACTIVE_FILL;

/**
 * An area whose page shown is open under it (Prompts over Topics): its words
 * as the current page's, without the card, which is its page's.
 */
export const NAV_ACTIVE_PARENT =
  'font-semibold text-foreground [&_svg]:text-gold-foreground dark:font-medium dark:text-primary dark:[&_svg]:text-current';

/**
 * A hover is a flat cream (the menu's --sidebar-hover, `menu-surface`), never
 * the lifted white card of the page you're on, so the two never mix.
 */
export const NAV_HOVER = 'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';

/**
 * A menu group's title (ANALYTICS, EXECUTION): near-black and semibold in
 * light mode, so the sections read at a glance on the menu (owner,
 * 7 Dec 2026, option D); its hint line stays grey. Dark mode has it in the gold
 * of Guide's edge (owner, 28 Dec 2026): in grey it was lost among the items.
 */
export const NAV_GROUP_TITLE =
  'text-xs font-semibold uppercase tracking-wider text-foreground dark:font-medium dark:text-gold';

/** The quieter line under a menu group's title: what the group helps a team do. */
export const NAV_GROUP_HINT = 'text-[11px] leading-4 text-muted-foreground';

/**
 * A menu item's row: its icon and label and the room around them. The
 * sidebar's links and setup's blurred preview of the menu both draw from
 * here, so the preview never drifts from the menu (owner, 12 Dec 2026).
 */
export const NAV_ITEM =
  'flex items-center gap-3 rounded-md px-2 py-1.5 text-[13px] font-medium transition-colors';

/**
 * A row at the menu's foot (Guide, Chat, Integrations, MCP) is as tall as
 * icons alone as it is with its name: a menu that opens under the pointer
 * must not move another row there (28 Dec 2026: a click on Integrations'
 * icon opened Chat). Everything under these rows keeps its height too.
 */
export const FOOT_ROW = 'min-h-8';

/** The menu's bottom row of buttons (collapse, theme, pin): the items' gray, not the button's black. */
export const MENU_BOTTOM_BUTTON =
  'h-8 w-8 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';

/** Guide's gold, in the app's menus and the public demo's. */
export const FOOT_HIGHLIGHT =
  'bg-gold/15 font-semibold text-foreground ring-1 ring-gold/50 ring-inset hover:bg-gold/25 hover:text-foreground [&_svg]:fill-gold/40 [&_svg]:text-gold-foreground';
