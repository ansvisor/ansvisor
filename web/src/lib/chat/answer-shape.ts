/**
 * What an answer is, from its Markdown alone (UX audit CH-10, CH-11).
 */

/** Fewer words than this and an answer isn't a page (CH-11). */
const PAGE_WORDS = 250;

/**
 * Whether an answer reads as a page to edit: a title (`# …`), or at least
 * two sections (`## …`) over PAGE_WORDS words. Open in Content Editor shows
 * on those only, not on a plain question's answer (CH-11).
 */
export function isContentAnswer(markdown: string): boolean {
  const text = markdown.replace(/```[\s\S]*?```/g, '');
  if (/^#\s+\S/m.test(text)) return true;
  const sections = text.match(/^##\s+\S/gm)?.length ?? 0;
  const words = text.split(/\s+/).filter(Boolean).length;
  return sections >= 2 && words >= PAGE_WORDS;
}

/** A Markdown (mdast) node, as far as this needs it. */
type MdNode = {
  type: string;
  value?: string;
  children?: MdNode[];
  align?: ('left' | 'right' | 'center' | null)[];
};

/** An action code alone in code marks, as models write it: `AC-12`. */
const CODE_ALONE = /^AC-\d{1,12}$/;

function codesAsText(node: MdNode): void {
  for (const child of node.children ?? []) {
    if (child.type === 'inlineCode' && child.value && CODE_ALONE.test(child.value.trim())) {
      child.type = 'text';
      child.value = child.value.trim();
    } else if (child.type !== 'code' && child.type !== 'link') {
      codesAsText(child);
    }
  }
}

/**
 * A remark plugin, before remarkActionRefs: an action code written in code
 * marks (`AC-12`) becomes plain text, so it links to its action as any
 * other code in the answer does (CH-10). Other code stays code.
 */
export function remarkCodeActionRefs() {
  return (tree: MdNode) => codesAsText(tree);
}

/** The longest first sentence that stands as an answer's lead. */
const LEAD_LENGTH = 160;

/**
 * Whether an answer opens with a short plain paragraph: its point, which the
 * page sets a step larger. Not a heading, a list, a table, a quote or code.
 */
export function hasLead(markdown: string): boolean {
  const first = markdown.trimStart().split(/\n\s*\n/, 1)[0];
  return (
    first.length > 0 &&
    first.length <= LEAD_LENGTH &&
    !first.includes('\n') &&
    !/^(#|[-*+]\s|\d+[.)]\s|>|\||`{3}|!\[)/.test(first)
  );
}

/** "12", "1,240", "48.4%", "+3", "-1.2 pts", "$39", "–": a figure, not words. */
const FIGURE = /^[+\-−±]?\s?[$€£₺]?\d[\d.,\s]*\s?(%|pts?|x|k|m)?$/i;
const NO_FIGURE = /^[–—-]?$/;

const wordsOf = (node: MdNode): string => node.value ?? (node.children ?? []).map(wordsOf).join('');

/**
 * A remark plugin: a table's column of figures only is aligned to its end,
 * as in the app's own tables, unless the answer aligned it itself.
 */
export function remarkFigureColumns() {
  return (tree: MdNode) => {
    for (const table of tree.children ?? []) {
      if (table.type !== 'table') continue;
      const rows = (table.children ?? []).slice(1);
      const columns = table.children?.[0]?.children?.length ?? 0;
      table.align = Array.from({ length: columns }, (_, i) => {
        if (table.align?.[i]) return table.align[i];
        const cells = rows.map((row) => wordsOf(row.children?.[i] ?? { type: 'none' }).trim());
        const figures = cells.filter((cell) => FIGURE.test(cell)).length;
        const rest = cells.filter((cell) => !FIGURE.test(cell) && !NO_FIGURE.test(cell)).length;
        return figures > 0 && rest === 0 ? 'right' : null;
      });
    }
  };
}
