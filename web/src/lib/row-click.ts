/**
 * Whether a click on a table row is the row's own, so the row may open its
 * panel (Tracked Prompts: See positions). A click on something inside the row
 * that does its own thing (a link, a button, a checkbox, a menu) is not, nor is
 * one from a menu or dialog the row opened (React passes portal clicks up to
 * the row, though they're outside it on the page), nor the end of a drag that
 * selected text. No React here.
 */
const OWN_CLICK = [
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'label',
  '[role="button"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[contenteditable="true"]',
].join(', ');

export function isRowOwnClick(
  event: { target: EventTarget | null; currentTarget: EventTarget | null },
  selection: Pick<Selection, 'isCollapsed'> | null = null,
): boolean {
  const { target, currentTarget } = event;
  if (!(target instanceof Element) || !(currentTarget instanceof Element)) return false;
  if (!currentTarget.contains(target)) return false;
  const own = target.closest(OWN_CLICK);
  if (own && currentTarget.contains(own)) return false;
  return !selection || selection.isCollapsed;
}
