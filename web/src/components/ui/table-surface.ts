/**
 * A table in a frame of its own, straight on the page or in a drawer (owner,
 * 2027-01-02): white rows under a light header band. Without it the page's
 * grey shows through the rows. Put it on the frame that carries the border
 * and the radius. The band is opaque, so a pinned header or column cell keeps
 * covering what scrolls under it.
 */
export const TABLE_SURFACE =
  'bg-card [&_thead_th]:bg-[color-mix(in_oklab,var(--muted)_65%,var(--card))] [&_thead_th]:text-xs [&_thead_th]:font-medium [&_thead_th]:text-muted-foreground';
