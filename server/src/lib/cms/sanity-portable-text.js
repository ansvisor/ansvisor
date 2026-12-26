import * as cheerio from 'cheerio';
import { htmlToRichText } from './contentful-richtext.js';
import { tableAsList } from './webflow-items.js';

/**
 * The page's HTML as Sanity's Portable Text (#2160): headings, paragraphs,
 * lists, quotes, links and bold, italic, underline and code, by the names
 * Sanity Studio gives them by default. Read through Contentful's Rich Text
 * (contentful-richtext.js), as Strapi's Blocks are. Portable Text has no
 * tables or rules of its own: a table goes as a list, a row an item, as in
 * Webflow. Images aren't sent (one goes in as an asset uploaded to the
 * dataset): they're counted.
 *
 * Every item of a list carries a `_key`, unique in it, which the Studio needs
 * to edit it.
 */

const MARKS = { bold: 'strong', italic: 'em', underline: 'underline', code: 'code' };

/** A block: its style, its spans, and the links its spans point to. */
function blockOf(key, style, nodes, list = {}) {
  const markDefs = [];
  const children = [];
  const span = (node, link) =>
    children.push({
      _type: 'span',
      _key: `${key}s${children.length}`,
      text: node.value,
      marks: [
        ...(node.marks ?? []).map((mark) => MARKS[mark.type]).filter(Boolean),
        ...(link ? [link] : []),
      ],
    });
  for (const node of nodes) {
    if (node.nodeType !== 'hyperlink') {
      span(node);
      continue;
    }
    const link = `${key}l${markDefs.length}`;
    markDefs.push({ _type: 'link', _key: link, href: node.data.uri });
    for (const inner of node.content) span(inner, link);
  }
  // A block without a span isn't one.
  if (!children.length) span({ value: '' });
  return { _type: 'block', _key: key, style, ...list, markDefs, children };
}

/** Several paragraphs as one line of inline nodes, a line break between them. */
const joined = (paragraphs) =>
  paragraphs.flatMap((p, i) =>
    i ? [{ nodeType: 'text', value: '\n', marks: [] }, ...p.content] : p.content,
  );

/** @returns {{ blocks: object[], images: number }} */
export function htmlToPortableText(html) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  // A table's list keeps no images: counted before.
  const inTables = $('table img').length;
  // Inner tables first: a cell holding one reads it as its list.
  for (const table of $('table').toArray().reverse()) tableAsList($, table);
  const { document, images } = htmlToRichText($.html());

  const blocks = [];
  const add = (style, nodes, list) => blocks.push(blockOf(`b${blocks.length}`, style, nodes, list));
  /** A list is flat in Portable Text: a block an item, its depth in `level`. */
  const addList = (node, level = 1) => {
    const listItem = node.nodeType === 'ordered-list' ? 'number' : 'bullet';
    for (const item of node.content) {
      add('normal', joined(item.content.filter((n) => n.nodeType === 'paragraph')), {
        listItem,
        level,
      });
      for (const inner of item.content.filter((n) => /-list$/.test(n.nodeType))) {
        addList(inner, level + 1);
      }
    }
  };
  for (const node of document.content) {
    const heading = /^heading-(\d)$/.exec(node.nodeType);
    if (heading) add(`h${heading[1]}`, node.content);
    else if (node.nodeType === 'paragraph') add('normal', node.content);
    else if (/-list$/.test(node.nodeType)) addList(node);
    else if (node.nodeType === 'blockquote') add('blockquote', joined(node.content));
  }
  return { blocks, images: images + inTables };
}
