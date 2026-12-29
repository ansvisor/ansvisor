/**
 * Marking the brand's and the competitors' names inside a rendered AI answer
 * (#3470). Names are found as tracking finds them (mention-match.ts): a
 * case-insensitive whole word, the longer name first ("Apple Music" over
 * "Apple"), any script.
 *
 * The marks are made on the Markdown tree, before it becomes React elements:
 * only the answer's words are split, never a link's address, a code span or
 * a code block, and nothing is ever set as raw HTML.
 */
import { brandQuoteNames, competitorQuoteNames } from '@/lib/answer-quote';
import { namesAny, nameSegmenter, type MentionKind } from '@/lib/mention-match';

/** The names an answer is marked by: the brand's and the competitors'. */
export interface HighlightNames {
  brand: string[];
  competitors: string[];
}

/**
 * The names from what the page already holds: the brand's name, its name
 * without a note in brackets and its other names; each competitor's name and
 * domain. A competitor named like the brand counts as the brand.
 */
export function answerHighlightNames(
  brand: { name: string | null | undefined; aliases?: readonly unknown[] | null } | null,
  competitors: readonly { name: string | null; domain: string | null }[],
): HighlightNames {
  const brandNames = brand
    ? brandQuoteNames({ name: brand.name, aliases: brand.aliases, domains: [] })
    : [];
  const own = new Set(brandNames.map((n) => n.toLowerCase()));
  return {
    brand: brandNames,
    competitors: competitorQuoteNames(competitors).filter((n) => !own.has(n.toLowerCase())),
  };
}

/** Whether there is any name to mark. */
export function hasHighlightNames(names: HighlightNames): boolean {
  return names.brand.length > 0 || names.competitors.length > 0;
}

/** The few Markdown tree shapes this walks; the rest pass through untouched. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

/** Code and raw HTML are shown as written: no marks inside them. */
const SKIPPED = new Set(['code', 'inlineCode', 'html', 'math', 'inlineMath', 'yaml']);

/**
 * A remark plugin that wraps each name in a text node in a `<mark>` with the
 * kind's class (`data-mention="brand" | "competitor"`). The pattern is built
 * once per plugin, not per text node, so long answers stay quick.
 */
export function remarkHighlightNames({
  names,
  className,
}: {
  names: HighlightNames;
  className: Record<MentionKind, string>;
}) {
  const full = nameSegmenter(names);
  const withStems = nameSegmenter(names, { stems: true });
  let segment = full;
  const active = hasHighlightNames(names);

  /** Whether a text node gives one of the brand's names in full. */
  const namesBrand = (node: MdNode): boolean =>
    !SKIPPED.has(node.type) &&
    ((node.type === 'text' && !!node.value && namesAny(node.value, names.brand)) ||
      (node.children ?? []).some(namesBrand));

  const walk = (node: MdNode): void => {
    if (!node.children || SKIPPED.has(node.type)) return;
    const next: MdNode[] = [];
    let changed = false;
    for (const child of node.children) {
      if (child.type !== 'text' || !child.value) {
        walk(child);
        next.push(child);
        continue;
      }
      const parts = segment(child.value);
      if (parts.length === 1 && !parts[0].kind) {
        next.push(child);
        continue;
      }
      changed = true;
      for (const part of parts) {
        next.push(
          part.kind
            ? {
                type: 'mentionMark',
                data: {
                  hName: 'mark',
                  hProperties: { className: className[part.kind], 'data-mention': part.kind },
                },
                children: [{ type: 'text', value: part.text }],
              }
            : { type: 'text', value: part.text },
        );
      }
    }
    if (changed) node.children = next;
  };

  return function attacher() {
    return (tree: MdNode) => {
      if (!active) return;
      // Named only by its site's first part ("Acme" for acme.com): mark that.
      segment = namesBrand(tree) ? full : withStems;
      walk(tree);
    };
  };
}
