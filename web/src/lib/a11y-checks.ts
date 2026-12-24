/**
 * Small accessibility checks for component tests (#3452): the axe rules the
 * Prompts and Citations pages broke, run on a rendered container without a
 * browser. Each returns the offending elements' outer HTML, so a failing
 * test shows what to fix.
 */

const CONTROLS = [
  'button',
  'a[href]',
  '[role="button"]',
  '[role="combobox"]',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="checkbox"]',
  '[role="switch"]',
].join(',');

function labelledByText(el: Element): string {
  const ids = el.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
  return ids
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ')
    .trim();
}

/** A subtree's text as a screen reader reads it: a child's aria-label for its content, nothing hidden. */
function nameFromContent(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (!(node instanceof Element) || node.getAttribute('aria-hidden') === 'true') return '';
  const label = node.getAttribute('aria-label')?.trim();
  if (label) return label;
  return [...node.childNodes].map(nameFromContent).join('');
}

/** The name a screen reader reads for a control, roughly as the browser computes it. */
export function accessibleName(el: Element): string {
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  const labelledBy = labelledByText(el);
  if (labelledBy) return labelledBy;
  // A combobox takes no name from its content (axe: button-name on Select triggers).
  const role = el.getAttribute('role');
  if (role !== 'combobox') {
    const text = [...el.childNodes].map(nameFromContent).join('').trim();
    if (text) return text;
  }
  return el.getAttribute('title')?.trim() ?? '';
}

const html = (el: Element) => el.outerHTML.slice(0, 200);

/** Buttons, links, comboboxes and menu items a screen reader can't name. */
export function unnamedControls(root: ParentNode): string[] {
  return [...root.querySelectorAll(CONTROLS)]
    .filter(
      (el) => !el.closest('[aria-hidden="true"]') && el.getAttribute('aria-hidden') !== 'true',
    )
    .filter((el) => !accessibleName(el))
    .map(html);
}

/**
 * Table header cells with nothing to read (axe: empty-table-header). A named
 * control inside, such as a select-all box, counts as something to read.
 */
export function emptyHeaders(root: ParentNode): string[] {
  return [...root.querySelectorAll('th')]
    .filter((th) => !th.getAttribute('aria-label'))
    .filter((th) => ![...th.childNodes].map(nameFromContent).join('').trim())
    .map(html);
}

/** An element with role="button" around another control (axe: nested-interactive). */
export function nestedControls(root: ParentNode): string[] {
  return [...root.querySelectorAll('[role="button"]')]
    .filter((el) => el.querySelector('button, a[href], input, select, textarea, [role="button"]'))
    .map(html);
}

/**
 * aria-label on an element whose role can't carry one, such as a plain span
 * or div (axe: aria-prohibited-attr).
 */
export function prohibitedLabels(root: ParentNode): string[] {
  return [
    ...root.querySelectorAll('span[aria-label]:not([role]), div[aria-label]:not([role])'),
  ].map(html);
}
