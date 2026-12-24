import { proxyRequest } from './composio.js';
import { docExportBody } from './docs-export.js';

/**
 * Send to Notion (#2174): a brief or a draft, as the blocks the Word export
 * writes (web/src/lib/content/draft-export.ts draftDocBlocks), becomes a new
 * page in the person's own Notion workspace. Each send creates a page and
 * never writes to an existing one.
 *
 * The page is a private top-level page in the workspace (a public
 * integration may create one without a parent page), so nobody picks where
 * pages go: the person moves it in Notion. The integration needs only
 * Notion's "Insert content" capability, and "Update content" to move a page
 * it couldn't finish to the trash.
 *
 * Notion takes at most 100 blocks a request, so the first ones go with the
 * page and the rest are appended in order. When a later part is refused,
 * the page goes to the trash: a send makes a whole page or none.
 */

/** The same body as a Google Docs send: the caller's account, the page's title, the blocks. */
export const notionExportBody = docExportBody;

const API = 'https://api.notion.com/v1';
/** The API version the requests are written for. */
export const NOTION_VERSION = '2026-03-11';
const HEADERS = { 'Notion-Version': NOTION_VERSION };
const pageId = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** Notion's limits: a text object's characters, a rich text's items, a request's blocks. */
const TEXT_MAX = 2000;
const ITEMS_MAX = 100;
const CHILDREN_MAX = 100;
/** A request's blocks, children included (Notion's 1,000), and its size (Notion's 500 KB). */
const ELEMENTS_MAX = 900;
const BYTES_MAX = 400_000;

/** A link Notion opens: a valid web address. Anything else stays plain text. */
function linkUrl(address) {
  if (!address || address.length > TEXT_MAX || !/^https?:\/\//i.test(address)) return null;
  try {
    new URL(address);
    return address;
  } catch {
    return null;
  }
}

/** An image Notion shows from its address: https only. */
function imageUrl(address) {
  const url = linkUrl(address);
  return url && /^https:\/\//i.test(url) ? url : null;
}

/** The text with each control character but a newline as a space: a run is one line. */
function clean(value) {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    out += code < 0x20 || code === 0x7f ? ' ' : ch;
  }
  return out;
}

/** The text in pieces of at most TEXT_MAX characters, never splitting a character. */
function pieces(value) {
  const out = [];
  let piece = '';
  for (const ch of value) {
    if (piece.length + ch.length > TEXT_MAX) {
      out.push(piece);
      piece = '';
    }
    piece += ch;
  }
  if (piece) out.push(piece);
  return out;
}

function textItem(content, { bold, italic, link }) {
  const item = { type: 'text', text: { content } };
  if (link) item.text.link = { url: link };
  if (bold || italic) item.annotations = { bold: Boolean(bold), italic: Boolean(italic) };
  return item;
}

/**
 * A paragraph's runs as Notion's pieces in order: rich text items, and, with
 * `blocks`, each image as its own image block between them. An image that
 * can't be one (not https, or `images` off, or where only text fits) is its
 * text, linked to its address.
 */
function segments(runs, { images, blocks = false, bold = false, italic = false }) {
  const out = [];
  const items = () => {
    const last = out.at(-1);
    if (last?.kind === 'text') return last.items;
    const next = { kind: 'text', items: [] };
    out.push(next);
    return next.items;
  };
  for (const r of runs) {
    if (r.break) {
      items().push(textItem('\n', {}));
      continue;
    }
    const picture = blocks && images && r.image ? imageUrl(r.image) : null;
    if (picture) {
      out.push({ kind: 'image', url: picture });
      continue;
    }
    const value = clean(r.image && !r.text ? r.image : r.text);
    if (!value) continue;
    const link = linkUrl(r.link ?? r.image);
    const style = { bold: r.bold || bold, italic: r.italics || italic, link };
    for (const piece of pieces(value)) items().push(textItem(piece, style));
  }
  return out;
}

/** A context that holds only text: the segments' items together. */
function inlineItems(runs, options) {
  return segments(runs, { ...options, blocks: false }).flatMap((s) => s.items ?? []);
}

/** Items in groups Notion takes, one per block. */
function chunks(items) {
  if (!items.length) return [[]];
  const out = [];
  for (let i = 0; i < items.length; i += ITEMS_MAX) out.push(items.slice(i, i + ITEMS_MAX));
  return out;
}

/**
 * Items for one place that holds a single rich text (a table cell): past
 * Notion's 100, the rest's words as one last plain item.
 */
function fitted(items) {
  if (items.length <= ITEMS_MAX) return items;
  const rest = items
    .slice(ITEMS_MAX - 1)
    .map((item) => item.text.content)
    .join('');
  return [...items.slice(0, ITEMS_MAX - 1), textItem(pieces(rest)[0] ?? '', {})];
}

const block = (type, body) => ({ object: 'block', type, [type]: body });
const textBlock = (type, items) => block(type, { rich_text: items });
const imageBlock = (url) => block('image', { type: 'external', external: { url } });

function plain(runs) {
  return runs
    .map((r) => r.text)
    .join('')
    .trim();
}

/**
 * The blocks as Notion blocks, in order. The page's title is the page's own,
 * so the first H1 that repeats it is left out. A list item's sub-items go
 * under it, one level deep as Notion takes them in a request. With `images`
 * off, each image is its linked address instead.
 */
export function notionBlocks(blocks, { title = '', images = true } = {}) {
  const out = [];
  let titleSkipped = false;
  let lastItem = null;
  for (const b of blocks) {
    if (b.kind !== 'item') lastItem = null;
    switch (b.kind) {
      case 'heading': {
        if (!titleSkipped && b.level === 1 && plain(b.runs) === title.trim()) {
          titleSkipped = true;
          break;
        }
        const [first, ...rest] = chunks(inlineItems(b.runs, { images }));
        out.push(textBlock('heading_' + b.level, first));
        for (const items of rest) out.push(textBlock('paragraph', items));
        break;
      }
      case 'paragraph':
        for (const s of segments(b.runs, { images, blocks: true })) {
          if (s.kind === 'image') out.push(imageBlock(s.url));
          else for (const items of chunks(s.items)) out.push(textBlock('paragraph', items));
        }
        break;
      case 'quote': {
        const items = b.paragraphs.flatMap((p, i) => [
          ...(i ? [textItem('\n', {})] : []),
          ...inlineItems(p, { images, italic: true }),
        ]);
        for (const group of chunks(items)) out.push(textBlock('quote', group));
        break;
      }
      case 'item': {
        const type = b.ordered ? 'numbered_list_item' : 'bulleted_list_item';
        const made = chunks(inlineItems(b.runs, { images })).map((items) => textBlock(type, items));
        const parent =
          b.level > 0 &&
          lastItem?.list === b.list &&
          (lastItem.block[lastItem.block.type].children?.length ?? 0) + made.length <= CHILDREN_MAX
            ? lastItem.block[lastItem.block.type]
            : null;
        if (parent) {
          parent.children = [...(parent.children ?? []), ...made];
        } else {
          out.push(...made);
          lastItem = { list: b.list, block: made.at(-1) };
        }
        break;
      }
      case 'table': {
        const width = Math.max(...b.rows.map((row) => row.cells.length));
        for (let i = 0; i < b.rows.length; i += CHILDREN_MAX) {
          const rows = b.rows.slice(i, i + CHILDREN_MAX);
          out.push(
            block('table', {
              table_width: width,
              has_column_header: rows[0].header,
              has_row_header: false,
              children: rows.map((row) =>
                block('table_row', {
                  cells: Array.from({ length: width }, (_, c) =>
                    fitted(inlineItems(row.cells[c] ?? [], { images, bold: row.header })),
                  ),
                }),
              ),
            }),
          );
        }
        break;
      }
    }
  }
  return out;
}

/** A block's count toward a request's limit: itself and its children. */
function elements(b) {
  return 1 + (b[b.type].children?.length ?? 0);
}

/** The blocks in requests Notion takes: at most 100, 900 elements and 400 KB each. */
export function requestGroups(blocks) {
  const out = [];
  let group = [];
  let count = 0;
  let bytes = 0;
  for (const b of blocks) {
    const size = JSON.stringify(b).length;
    if (
      group.length &&
      (group.length >= CHILDREN_MAX ||
        count + elements(b) > ELEMENTS_MAX ||
        bytes + size > BYTES_MAX)
    ) {
      out.push(group);
      group = [];
      count = 0;
      bytes = 0;
    }
    group.push(b);
    count += elements(b);
    bytes += size;
  }
  if (group.length) out.push(group);
  return out;
}

function failed(result) {
  return result.status < 200 || result.status >= 300;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A call to Notion; a 429 waits as Notion says (up to 5 s) and is tried once more. */
async function notion(accountId, request) {
  const call = () => proxyRequest(accountId, { ...request, headers: HEADERS });
  const result = await call();
  if (result.status !== 429) return result;
  const after = Number(result.headers?.['retry-after']);
  await pause(Math.min(Number.isFinite(after) && after > 0 ? after : 1, 5) * 1000);
  return call();
}

/** Writes the page; its id, or the status Notion refused it with. */
async function writePage(accountId, { title, blocks }) {
  const [first = [], ...rest] = requestGroups(blocks);
  const created = await notion(accountId, {
    method: 'POST',
    endpoint: API + '/pages',
    body: {
      parent: { type: 'workspace', workspace: true },
      properties: { title: { title: [textItem(title, {})] } },
      children: first,
    },
  });
  if (failed(created)) return { refused: created.status };
  const id = created.data?.id;
  if (typeof id !== 'string' || !pageId.test(id)) throw new Error('Notion create failed.');
  for (const children of rest) {
    const appended = await notion(accountId, {
      method: 'PATCH',
      endpoint: API + '/blocks/' + id + '/children',
      body: { children },
    });
    if (failed(appended)) {
      // Half a page is no page: to the trash, where the person can still find it.
      await notion(accountId, {
        method: 'PATCH',
        endpoint: API + '/pages/' + id,
        body: { in_trash: true },
      }).catch(() => {});
      return { refused: appended.status };
    }
  }
  return { id };
}

const hasImages = (blocks) =>
  blocks.some((b) => b.type === 'image' || b[b.type].children?.some((c) => c.type === 'image'));

/**
 * Create the page in the account's workspace and write the blocks into it.
 * Notion refuses a request whose image address it won't take (400); the page
 * is then written again with each image as its link. Returns the page's address.
 */
export async function exportNotionPage(accountId, { title, blocks }) {
  const withImages = notionBlocks(blocks, { title });
  let result = await writePage(accountId, { title, blocks: withImages });
  if (result.refused === 400 && hasImages(withImages)) {
    result = await writePage(accountId, {
      title,
      blocks: notionBlocks(blocks, { title, images: false }),
    });
  }
  if (!result.id) throw new Error('Notion write failed.');
  return 'https://www.notion.so/' + result.id.replace(/-/g, '');
}
