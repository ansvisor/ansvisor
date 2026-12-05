/**
 * A row of choices where one is picked (Table | Locations, Rolling | Daily,
 * Monthly | Yearly…), in the menu's language (owner, 5 Dec 2026): no band
 * behind the row in light mode, the picked choice in the menu's cream, a
 * hover a lighter cream. Dark mode keeps its band and raised chip. The row
 * itself drops its band: `bg-transparent dark:bg-muted/40`.
 */

export const SEGMENT_ON = 'bg-sidebar-accent text-foreground dark:bg-background dark:shadow-sm';

export const SEGMENT_OFF =
  'text-muted-foreground hover:bg-sidebar-accent/55 hover:text-foreground dark:hover:bg-transparent';
