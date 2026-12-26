import { z } from 'zod';
import { proxyRequest } from './composio.js';

/**
 * Send to Google Docs (#2173): a brief or a draft, as the blocks the Word
 * export writes (web/src/lib/content/draft-export.ts draftBlocks), becomes a
 * new Doc in the person's own Drive. Each send creates a Doc and never
 * writes to an existing one.
 *
 * The auth config asks only for drive.file, which lets the Docs API create a
 * document and fill the ones it created. Calls go through Composio's proxy
 * (JSON only), so the Doc is written with documents.create and one atomic
 * documents.batchUpdate.
 *
 * The requests insert the blocks from the last to the first, each at index 1,
 * the start of the body: a block's own positions are then known from its own
 * text alone, whatever came after it (a table's size, list tabs Google
 * removes). Text inserted at an index takes the paragraph and text style found
 * there, so each block first resets both before setting its own.
 */

/** A link Google Docs opens: a web or e-mail address. Anything else stays plain text. */
const LINK = /^(https?:\/\/|mailto:)/i;
const run = z
  .object({
    text: z.string().max(20_000),
    bold: z.boolean().optional(),
    italics: z.boolean().optional(),
    link: z.string().max(2048).optional(),
    break: z.boolean().optional(),
    image: z.string().max(2048).optional(),
  })
  .strict();
const runs = z.array(run).max(2000);
export const docBlock = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('heading'),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    runs,
  }),
  z.object({ kind: z.literal('paragraph'), runs }),
  z.object({ kind: z.literal('quote'), paragraphs: z.array(runs).max(200) }),
  z.object({
    kind: z.literal('item'),
    ordered: z.boolean(),
    level: z.number().int().min(0).max(8),
    list: z.number().int().min(0),
    runs,
  }),
  z.object({
    kind: z.literal('table'),
    rows: z
      .array(z.object({ header: z.boolean(), cells: z.array(runs).min(1).max(20) }))
      .min(1)
      .max(500),
  }),
]);

export const docExportBody = z.object({
  // The caller's own Composio connected account (routes/integrations.js checks it).
  accountId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
  // The Doc's name in Drive: the page's title, or the brief's (web/messages: docs).
  title: z.string().trim().min(1).max(200),
  blocks: z.array(docBlock).min(1).max(5000),
});

const api = 'https://docs.googleapis.com/v1/documents';
const documentId = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);

/** A quote's indent, in points, as Word's (720 twips). */
const QUOTE_INDENT = 36;
const HEADING = { 1: 'HEADING_1', 2: 'HEADING_2', 3: 'HEADING_3' };

/**
 * A paragraph's text and what goes in it: the runs' text (a line break as
 * Google's vertical tab), the formatted stretches, and each image's offset.
 * An image Google can't be asked to fetch (no https address), or any image
 * when `images` is off, is written as its text, linked to its address.
 */
function paragraphText(list, { images, bold = false, italics = false }) {
  let text = '';
  const styles = [];
  const pictures = [];
  for (const r of list) {
    if (r.break) {
      text += '\u000b';
      continue;
    }
    const picture = r.image && /^https:\/\//i.test(r.image) && r.image.length <= 2000;
    if (r.image && picture && images) {
      pictures.push({ offset: text.length, uri: r.image });
      continue;
    }
    const value = r.image && !r.text ? r.image : r.text;
    const clean = withoutControlCharacters(value);
    if (!clean) continue;
    const address = r.link ?? r.image;
    const link = address && LINK.test(address) ? address : undefined;
    if (r.bold || bold || r.italics || italics || link) {
      styles.push({
        start: text.length,
        end: text.length + clean.length,
        bold: Boolean(r.bold || bold),
        italic: Boolean(r.italics || italics),
        link,
      });
    }
    text += clean;
  }
  return { text, styles, pictures };
}

/**
 * The text with each control character Google refuses (all but its own line
 * breaks, written apart) as a space, and any newline too: a run is one line.
 */
function withoutControlCharacters(value) {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    out += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  return out;
}

const range = (start, end) => ({ startIndex: start, endIndex: end });

/**
 * The requests that write one paragraph at index 1, then style it: its own
 * paragraph style and text styles, its images last (each adds one to the
 * positions after it, so from the last one back). Google sizes each image
 * from its own resolution, within the page or the cell.
 */
function paragraphRequests(list, { style, indent = 0, images, bold, italics }) {
  const { text, styles, pictures } = paragraphText(list, { images, bold, italics });
  const end = 1 + text.length + 1;
  const requests = [
    { insertText: { location: { index: 1 }, text: text + '\n' } },
    {
      updateParagraphStyle: {
        range: range(1, end),
        paragraphStyle: {
          namedStyleType: style,
          indentStart: { magnitude: indent, unit: 'PT' },
          indentFirstLine: { magnitude: indent, unit: 'PT' },
        },
        fields: 'namedStyleType,indentStart,indentFirstLine',
      },
    },
    { deleteParagraphBullets: { range: range(1, end) } },
  ];
  if (text.length) {
    requests.push({
      updateTextStyle: {
        range: range(1, 1 + text.length),
        textStyle: {},
        fields: 'bold,italic,link',
      },
    });
  }
  for (const s of styles) {
    requests.push({
      updateTextStyle: {
        range: range(1 + s.start, 1 + s.end),
        textStyle: {
          bold: s.bold,
          italic: s.italic,
          ...(s.link ? { link: { url: s.link } } : {}),
        },
        fields: s.link ? 'bold,italic,link' : 'bold,italic',
      },
    });
  }
  for (const p of [...pictures].reverse()) {
    requests.push({
      insertInlineImage: {
        location: { index: 1 + p.offset },
        uri: p.uri,
      },
    });
  }
  return requests;
}

/**
 * A table at index 1. Google puts a paragraph before it, so the table starts
 * at 2; each row takes one position and each empty cell two (its start and its
 * paragraph's newline), so cell (r, c)'s paragraph is at
 * 2 + 1 + r × (1 + 2 × columns) + 1 + 2c + 1. The cells are filled from the
 * last one back, so the earlier positions hold. Every new cell takes the style
 * of the block below the table: above a page's H1, Google makes the cells
 * normal text with the H1's size written on them. So all of them are reset
 * while still empty, and each cell's text again, in every text style (`*`).
 */
function tableRequests(rows, { images }) {
  const columns = Math.max(...rows.map((row) => row.cells.length));
  const table = 2;
  const end = table + 1 + rows.length * (1 + 2 * columns);
  const requests = [
    { insertTable: { rows: rows.length, columns, location: { index: 1 } } },
    {
      updateParagraphStyle: {
        range: range(1, end),
        paragraphStyle: {
          namedStyleType: 'NORMAL_TEXT',
          indentStart: { magnitude: 0, unit: 'PT' },
          indentFirstLine: { magnitude: 0, unit: 'PT' },
        },
        fields: 'namedStyleType,indentStart,indentFirstLine',
      },
    },
    { deleteParagraphBullets: { range: range(1, end) } },
    { updateTextStyle: { range: range(1, end), textStyle: {}, fields: '*' } },
  ];
  for (let r = rows.length - 1; r >= 0; r -= 1) {
    for (let c = columns - 1; c >= 0; c -= 1) {
      const cell = rows[r].cells[c] ?? [];
      const at = table + 1 + r * (1 + 2 * columns) + 1 + 2 * c + 1;
      const { text, styles, pictures } = paragraphText(cell, {
        images,
        bold: rows[r].header,
      });
      if (!text && !pictures.length) continue;
      if (text) {
        requests.push(
          { insertText: { location: { index: at }, text } },
          {
            updateTextStyle: {
              range: range(at, at + text.length),
              textStyle: {},
              fields: '*',
            },
          },
        );
      }
      for (const s of styles) {
        requests.push({
          updateTextStyle: {
            range: range(at + s.start, at + s.end),
            textStyle: {
              bold: s.bold,
              italic: s.italic,
              ...(s.link ? { link: { url: s.link } } : {}),
            },
            fields: s.link ? 'bold,italic,link' : 'bold,italic',
          },
        });
      }
      for (const p of [...pictures].reverse()) {
        requests.push({
          insertInlineImage: {
            location: { index: at + p.offset },
            uri: p.uri,
          },
        });
      }
    }
  }
  return requests;
}

/**
 * One list's items at index 1: each item's text after a tab per level, then
 * Google's bullets over them all (it reads the tabs as levels and removes
 * them). Numbered when its first item is.
 */
function listRequests(items, { images }) {
  const parts = items.map((item) => {
    const { text, styles, pictures } = paragraphText(item.runs, { images });
    return { tabs: '\t'.repeat(item.level), text, styles, pictures };
  });
  const whole = parts.map((p) => p.tabs + p.text + '\n').join('');
  const end = 1 + whole.length;
  const requests = [
    { insertText: { location: { index: 1 }, text: whole } },
    {
      updateParagraphStyle: {
        range: range(1, end),
        paragraphStyle: {
          namedStyleType: 'NORMAL_TEXT',
          indentStart: { magnitude: 0, unit: 'PT' },
          indentFirstLine: { magnitude: 0, unit: 'PT' },
        },
        fields: 'namedStyleType,indentStart,indentFirstLine',
      },
    },
    { deleteParagraphBullets: { range: range(1, end) } },
    { updateTextStyle: { range: range(1, end - 1), textStyle: {}, fields: 'bold,italic,link' } },
  ];
  // Text styles and images before the bullets: the tabs still hold their places.
  const pictures = [];
  let at = 1;
  for (const p of parts) {
    const start = at + p.tabs.length;
    for (const s of p.styles) {
      requests.push({
        updateTextStyle: {
          range: range(start + s.start, start + s.end),
          textStyle: {
            bold: s.bold,
            italic: s.italic,
            ...(s.link ? { link: { url: s.link } } : {}),
          },
          fields: s.link ? 'bold,italic,link' : 'bold,italic',
        },
      });
    }
    for (const picture of p.pictures) pictures.push({ ...picture, at: start + picture.offset });
    at += p.tabs.length + p.text.length + 1;
  }
  // Each image adds one position: the bullets' range grows by as many.
  for (const p of [...pictures].reverse()) {
    requests.push({
      insertInlineImage: {
        location: { index: p.at },
        uri: p.uri,
      },
    });
  }
  requests.push({
    createParagraphBullets: {
      range: range(1, end + pictures.length),
      bulletPreset: items[0].ordered ? 'NUMBERED_DECIMAL_ALPHA_ROMAN' : 'BULLET_DISC_CIRCLE_SQUARE',
    },
  });
  return requests;
}

/** The blocks in order, one list's items together. */
function groups(blocks) {
  const out = [];
  for (const block of blocks) {
    const last = out.at(-1);
    if (block.kind === 'item' && last?.kind === 'list' && last.list === block.list) {
      last.items.push(block);
    } else if (block.kind === 'item') {
      out.push({ kind: 'list', list: block.list, items: [block] });
    } else {
      out.push(block);
    }
  }
  return out;
}

/**
 * The batchUpdate requests that write the blocks into an empty Doc. With
 * `images` off, each image is its linked address instead.
 */
export function docRequests(blocks, { images = true } = {}) {
  const requests = [];
  for (const group of groups(blocks).reverse()) {
    switch (group.kind) {
      case 'heading':
        requests.push(...paragraphRequests(group.runs, { style: HEADING[group.level], images }));
        break;
      case 'paragraph':
        requests.push(...paragraphRequests(group.runs, { style: 'NORMAL_TEXT', images }));
        break;
      case 'quote':
        for (const p of [...group.paragraphs].reverse()) {
          requests.push(
            ...paragraphRequests(p, {
              style: 'NORMAL_TEXT',
              indent: QUOTE_INDENT,
              images,
              italics: true,
            }),
          );
        }
        break;
      case 'list':
        requests.push(...listRequests(group.items, { images }));
        break;
      case 'table':
        requests.push(...tableRequests(group.rows, { images }));
        break;
    }
  }
  return requests;
}

function hasImages(requests) {
  return requests.some((request) => request.insertInlineImage);
}

function failed(result) {
  return result.status < 200 || result.status >= 300;
}

/**
 * Create the Doc in the account's Drive and write the blocks into it.
 * Google fetches each image from its address while writing; when it can't
 * (a private address), the whole write is refused and nothing is written,
 * so it is written again with each image as its link. Returns the Doc's address.
 */
export async function exportDoc(accountId, { title, blocks }) {
  const created = await proxyRequest(accountId, {
    method: 'POST',
    endpoint: api,
    body: { title },
  });
  if (failed(created) || !documentId.safeParse(created.data?.documentId).success) {
    throw new Error('Google Docs create failed.');
  }
  const id = created.data.documentId;
  const write = (requests) =>
    proxyRequest(accountId, {
      method: 'POST',
      endpoint: api + '/' + id + ':batchUpdate',
      body: { requests },
    });
  const requests = docRequests(blocks);
  let result = await write(requests);
  if (failed(result) && result.status === 400 && hasImages(requests)) {
    result = await write(docRequests(blocks, { images: false }));
  }
  if (failed(result)) throw new Error('Google Docs write failed.');
  return 'https://docs.google.com/document/d/' + id + '/edit';
}
