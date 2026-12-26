/**
 * What the card's picture (lib/card-image.ts) and a table that draws only the
 * rows in sight (components/ui/windowed-table-body.tsx) tell each other: the
 * picture is of the table's first rows, wherever it is scrolled to. Apart from
 * card-image.ts, which a page reads only when a picture is asked for.
 */

/** Sent to the card just before it is copied: draw the rows the picture needs, at once. */
export const CARD_IMAGE_BEFORE = 'card-image:before';
/** Sent once the card is copied. */
export const CARD_IMAGE_AFTER = 'card-image:after';

/** The most rows of a table: more can't be read on a slide, and take seconds to draw. */
export const CARD_IMAGE_ROWS = 20;
