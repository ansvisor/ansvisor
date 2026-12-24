import * as cheerio from 'cheerio';

/**
 * The page's HTML as a Contentful Rich Text document (#2158): headings,
 * paragraphs, lists, quotes, rules, tables, links and bold, italic,
 * underline and code. Images aren't sent (Rich Text embeds an image only
 * as an asset uploaded to the space): they're counted, so the send can say
 * so. Scripts, styles and embeds are left out; anything else goes as its
 * text.
 */

const SKIP = new Set([
  'script',
  'style',
  'noscript',
  'iframe',
  'template',
  'svg',
  'form',
  'button',
  'input',
  'head',
  'video',
  'audio',
  'object',
  'embed',
]);
const HEADINGS = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const MARKS = {
  b: 'bold',
  strong: 'bold',
  i: 'italic',
  em: 'italic',
  u: 'underline',
  code: 'code',
};
const BLOCK_TAGS = new Set([
  'p',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'table',
  'pre',
  'figure',
  'div',
  'section',
  'article',
  'main',
  'header',
  'footer',
  'aside',
  'nav',
  'dl',
  'dt',
  'dd',
  'figcaption',
  'thead',
  'tbody',
  'tfoot',
  'tr',
]);

const text = (value, marks = []) => ({
  nodeType: 'text',
  value,
  marks: [...new Set(marks)].map((type) => ({ type })),
  data: {},
});
const block = (nodeType, content, data = {}) => ({ nodeType, data, content });
/** A paragraph never empty: Contentful wants a text node in each. */
const paragraph = (inlines) => block('paragraph', inlines.length ? inlines : [text('')]);
/** Whether inline nodes hold any visible text. */
const hasText = (inlines) =>
  inlines.some((n) => (n.nodeType === 'text' ? n.value.trim() : n.content?.length));

/** A link's address when it's one a reader can follow. */
const linkOf = (href) => {
  const value = String(href ?? '').trim();
  return /^(https?:|mailto:|tel:)/i.test(value) ? value : null;
};

/**
 * @returns {{ document: object, images: number }}
 */
export function htmlToRichText(html) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  let images = 0;

  /** Inline nodes of `nodes`, with the marks around them; `inLink` keeps links out of links. */
  const inline = (nodes, marks = [], inLink = false) => {
    const out = [];
    for (const node of nodes) {
      if (node.type === 'text') {
        const value = node.data.replace(/\s+/g, ' ');
        if (value) out.push(text(value, marks));
        continue;
      }
      if (node.type !== 'tag') continue;
      const tag = node.name.toLowerCase();
      if (SKIP.has(tag)) continue;
      if (tag === 'img') {
        images++;
        continue;
      }
      if (tag === 'br') {
        out.push(text('\n', marks));
        continue;
      }
      const children = node.children ?? [];
      if (tag === 'a' && !inLink) {
        const uri = linkOf($(node).attr('href'));
        const inner = inline(children, marks, true);
        if (uri && hasText(inner)) out.push(block('hyperlink', inner, { uri }));
        else out.push(...inner);
        continue;
      }
      out.push(...inline(children, MARKS[tag] ? [...marks, MARKS[tag]] : marks, inLink));
    }
    return out;
  };

  /** Trims a paragraph's first and last text, and drops one with nothing in it. */
  const tidy = (inlines) => {
    const list = inlines.filter((n) => n.nodeType !== 'text' || n.value !== '');
    if (list[0]?.nodeType === 'text') list[0] = { ...list[0], value: list[0].value.trimStart() };
    const last = list.length - 1;
    if (list[last]?.nodeType === 'text') {
      list[last] = { ...list[last], value: list[last].value.trimEnd() };
    }
    return hasText(list) ? list.filter((n) => n.nodeType !== 'text' || n.value !== '') : [];
  };

  /** A list's items: each holds paragraphs and lists. */
  const listItems = (node) =>
    (node.children ?? [])
      .filter((c) => c.type === 'tag' && c.name.toLowerCase() === 'li')
      .map((li) => {
        const content = blocks(li.children ?? [], { inList: true });
        return block('list-item', content.length ? content : [paragraph([])]);
      });

  /** A table's rows, from thead, tbody and tfoot alike; each cell holds paragraphs. */
  const tableRows = (node) => {
    const rows = [];
    $(node)
      .find('tr')
      .each((_, tr) => {
        if ($(tr).closest('table')[0] !== node) return;
        const cells = (tr.children ?? [])
          .filter((c) => c.type === 'tag' && ['td', 'th'].includes(c.name.toLowerCase()))
          .map((cell) => {
            const content = blocks(cell.children ?? [], { inCell: true });
            return block(
              cell.name.toLowerCase() === 'th' ? 'table-header-cell' : 'table-cell',
              content.length ? content : [paragraph([])],
            );
          });
        if (cells.length) rows.push(block('table-row', cells));
      });
    return rows;
  };

  /**
   * Block nodes of `nodes`; loose inline content between blocks becomes a
   * paragraph. In a list item only paragraphs and lists, in a quote or a
   * table cell only paragraphs, as Rich Text takes them.
   */
  const blocks = (nodes, where = {}) => {
    const out = [];
    let loose = [];
    const flush = () => {
      const kept = tidy(loose);
      if (kept.length) out.push(paragraph(kept));
      loose = [];
    };
    const flat = where.inCell || where.inQuote;
    for (const node of nodes) {
      const tag = node.type === 'tag' ? node.name.toLowerCase() : null;
      if (!tag || !BLOCK_TAGS.has(tag)) {
        loose.push(...inline([node]));
        continue;
      }
      flush();
      const children = node.children ?? [];
      if (tag in HEADINGS) {
        const content = tidy(inline(children));
        if (!content.length) continue;
        out.push(
          flat || where.inList
            ? paragraph(content.map((n) => (n.nodeType === 'text' ? markBold(n) : n)))
            : block(`heading-${HEADINGS[tag]}`, content),
        );
      } else if (tag === 'p' || tag === 'dt' || tag === 'dd' || tag === 'figcaption') {
        const content = tidy(inline(children));
        if (content.length) out.push(paragraph(content));
      } else if (tag === 'ul' || tag === 'ol') {
        const items = listItems(node);
        if (!items.length) continue;
        if (flat) out.push(...items.flatMap((item) => item.content));
        else out.push(block(tag === 'ul' ? 'unordered-list' : 'ordered-list', items));
      } else if (tag === 'blockquote') {
        const content = blocks(children, { inQuote: true });
        if (!content.length) continue;
        if (flat || where.inList) out.push(...content);
        else out.push(block('blockquote', content));
      } else if (tag === 'hr') {
        if (!flat && !where.inList) out.push(block('hr', []));
      } else if (tag === 'pre') {
        const value = $(node).text().replace(/\n$/, '');
        if (value.trim()) out.push(paragraph([text(value, ['code'])]));
      } else if (tag === 'table') {
        const rows = tableRows(node);
        if (!rows.length) continue;
        if (flat || where.inList) {
          for (const row of rows) for (const cell of row.content) out.push(...cell.content);
        } else out.push(block('table', rows));
      } else {
        // A wrapper (div, section, figure…): its own blocks, in place.
        out.push(...blocks(children, where));
      }
    }
    flush();
    return out;
  };

  const content = blocks($.root()[0].children ?? []);
  return {
    document: block('document', content.length ? content : [paragraph([])]),
    images,
  };
}

/** A heading's text where Rich Text takes no heading: as bold. */
function markBold(node) {
  return node.marks.some((m) => m.type === 'bold')
    ? node
    : { ...node, marks: [...node.marks, { type: 'bold' }] };
}
