/**
 * A row of choices where one is picked (Table | Locations, Rolling | Daily,
 * Monthly | Yearly…), in the menu's language: no band behind the row in
 * light mode, the picked choice white with a thin gold ring (owner, 6 Dec
 * 2026), a hover a light cream. Dark mode keeps its band and raised chip. The
 * row itself drops its band: `bg-transparent dark:bg-muted/40`.
 */

export const SEGMENT_ON =
  'bg-card text-foreground shadow-[0_0_0_1px_var(--gold)] dark:bg-background dark:shadow-sm';

export const SEGMENT_OFF =
  'text-muted-foreground hover:bg-sidebar-accent/55 hover:text-foreground dark:hover:bg-transparent';
