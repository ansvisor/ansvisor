import { randomBytes } from 'node:crypto';
import * as cheerio from 'cheerio';
import { htmlToRichText } from './contentful-richtext.js';
import { tableAsList } from './webflow-items.js';

/**
 * The page's HTML as Payload's rich text (#2162): the Lexical editor's saved
 * state, with headings, paragraphs, lists, quotes, links and bold, italic,
 * underline and code. Read through Contentful's Rich Text
 * (contentful-richtext.js), as Strapi's Blocks are. Only what Payload's
 * default editor knows is written: an editor can't open a node it doesn't
 * know. So a table goes as a list, a row an item, and rules are left out.
 * Images aren't sent (rich text takes one from an upload collection only):
 * they're counted.
 */

/** Lexical keeps a text's marks as bits of one number. */
const FORMAT = { bold: 1, italic: 2, underline: 8, code: 16 };

const element = (type, children, more = {}) => ({
  type,
  format: '',
  indent: 0,
  version: 1,
  direction: null,
  ...more,
  children,
});

/** Text nodes, a line break between lines, as Lexical keeps them. */
const textOf = (node) =>
  node.value.split('\n').flatMap((line, i) => [
    ...(i ? [{ type: 'linebreak', version: 1 }] : []),
    ...(line
      ? [
          {
            type: 'text',
            text: line,
            format: (node.marks ?? []).reduce((bits, mark) => bits | (FORMAT[mark.type] ?? 0), 0),
            detail: 0,
            mode: 'normal',
            style: '',
            version: 1,
          },
        ]
      : []),
  ]);

/** Inline nodes: text, line breaks and links. */
const inline = (nodes) =>
  nodes.flatMap((node) =>
    node.nodeType === 'hyperlink'
      ? [
          element('link', node.content.flatMap(textOf), {
            version: 3,
            id: randomBytes(12).toString('hex'),
            fields: { linkType: 'custom', newTab: false, url: node.data.uri },
          }),
        ]
      : textOf(node),
  );

/** Several paragraphs as one line of inline nodes, a line break between them. */
const joined = (paragraphs) =>
  inline(
    paragraphs.flatMap((p, i) => [
      ...(i ? [{ nodeType: 'text', value: '\n', marks: [] }] : []),
      ...p.content,
    ]),
  );

/** A list; an inner one is alone in an item of its own, after the item it belongs to. */
function listOf(node, indent = 0) {
  const ordered = node.nodeType === 'ordered-list';
  let value = 1;
  const items = node.content.flatMap((item) => {
    const paragraphs = item.content.filter((n) => n.nodeType === 'paragraph');
    const lists = item.content.filter((n) => /-list$/.test(n.nodeType));
    const own = element('listitem', joined(paragraphs), { indent, value: value++ });
    return [
      own,
      ...lists.map((list) => element('listitem', [listOf(list, indent + 1)], { indent, value })),
    ];
  });
  return element('list', items, {
    listType: ordered ? 'number' : 'bullet',
    start: 1,
    tag: ordered ? 'ol' : 'ul',
  });
}

function nodeOf(node) {
  const heading = /^heading-(\d)$/.exec(node.nodeType);
  if (heading) return element('heading', inline(node.content), { tag: `h${heading[1]}` });
  if (node.nodeType === 'paragraph') {
    return element('paragraph', inline(node.content), { textFormat: 0, textStyle: '' });
  }
  if (/-list$/.test(node.nodeType)) return listOf(node);
  if (node.nodeType === 'blockquote') return element('quote', joined(node.content));
  return null;
}

/** @returns {{ state: { root: object }, images: number }} */
export function htmlToLexical(html) {
  const $ = cheerio.load(String(html ?? ''), null, false);
  // A table's list keeps no images: counted before.
  const inTables = $('table img').length;
  // Inner tables first: a cell holding one reads it as its list.
  for (const table of $('table').toArray().reverse()) tableAsList($, table);
  const { document, images } = htmlToRichText($.html());
  const children = document.content.map(nodeOf).filter(Boolean);
  // Lexical refuses a root with nothing in it.
  return {
    state: {
      root: element(
        'root',
        children.length ? children : [element('paragraph', [], { textFormat: 0, textStyle: '' })],
      ),
    },
    images: images + inTables,
  };
}
