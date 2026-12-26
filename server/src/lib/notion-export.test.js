import { beforeEach, describe, expect, it, vi } from 'vitest';
import created from './__fixtures__/notion/pages-create.json' with { type: 'json' };
import appended from './__fixtures__/notion/blocks-append.json' with { type: 'json' };
import imageRefused from './__fixtures__/notion/validation-error-image.json' with { type: 'json' };
import rateLimited from './__fixtures__/notion/rate-limited.json' with { type: 'json' };

const proxy = vi.fn();
vi.mock('./composio.js', () => ({ proxyRequest: (...args) => proxy(...args) }));

const { NOTION_VERSION, exportNotionPage, notionBlocks, notionExportBody, requestGroups } =
  await import('./notion-export.js');

const PAGE = 'https://www.notion.so/598337872cf94fdf8782e53db20768a5';
const PAGE_ID = '59833787-2cf9-4fdf-8782-e53db20768a5';

/** What a draft's Word export gives: the fields' table, its H1, text, lists, a quote, an image. */
const blocks = [
  {
    kind: 'table',
    rows: [
      { header: true, cells: [[{ text: 'Field' }], [{ text: 'Value' }]] },
      { header: false, cells: [[{ text: 'Slug' }], [{ text: 'best-running-shoes' }]] },
    ],
  },
  { kind: 'heading', level: 1, runs: [{ text: 'Best running shoes' }] },
  {
    kind: 'paragraph',
    runs: [
      { text: 'Pick ' },
      { text: 'support', bold: true },
      { text: ' first, see ' },
      { text: 'our guide', link: 'https://example.com/guide', italics: true },
      { text: '.' },
    ],
  },
  { kind: 'heading', level: 2, runs: [{ text: 'Why it matters' }] },
  { kind: 'item', ordered: false, level: 0, list: 0, runs: [{ text: 'Arch' }] },
  { kind: 'item', ordered: false, level: 1, list: 0, runs: [{ text: 'Flat feet' }] },
  { kind: 'item', ordered: false, level: 0, list: 0, runs: [{ text: 'Heel' }] },
  { kind: 'item', ordered: true, level: 0, list: 1, runs: [{ text: 'Try them on' }] },
  { kind: 'quote', paragraphs: [[{ text: 'Run tall.' }], [{ text: 'Land soft.' }]] },
  {
    kind: 'paragraph',
    runs: [
      { text: 'Before ' },
      { text: 'Shoe', image: 'https://cdn.example.com/shoe.png' },
      { text: ' after' },
    ],
  },
];

const text = (content, extra = {}) => ({ type: 'text', text: { content }, ...extra });
const types = (list) => list.map((b) => b.type);

describe('the blocks as Notion blocks', () => {
  it('writes every block in order, without the H1 that repeats the title', () => {
    const out = notionBlocks(blocks, { title: 'Best running shoes' });
    expect(types(out)).toEqual([
      'table',
      'paragraph',
      'heading_2',
      'bulleted_list_item',
      'bulleted_list_item',
      'numbered_list_item',
      'quote',
      'paragraph',
      'image',
      'paragraph',
    ]);
    expect(out[0].table).toMatchObject({ table_width: 2, has_column_header: true });
    expect(out[0].table.children[0].table_row.cells[0]).toEqual([
      text('Field', { annotations: { bold: true, italic: false } }),
    ]);
    expect(out[1].paragraph.rich_text).toEqual([
      text('Pick '),
      text('support', { annotations: { bold: true, italic: false } }),
      text(' first, see '),
      {
        type: 'text',
        text: { content: 'our guide', link: { url: 'https://example.com/guide' } },
        annotations: { bold: false, italic: true },
      },
      text('.'),
    ]);
    // The sub-item goes under its item.
    expect(out[3].bulleted_list_item.children).toEqual([
      {
        object: 'block',
        type: 'bulleted_list_item',
        bulleted_list_item: { rich_text: [text('Flat feet')] },
      },
    ]);
    expect(out[6].quote.rich_text.map((i) => i.text.content)).toEqual([
      'Run tall.',
      '\n',
      'Land soft.',
    ]);
    expect(out[8].image).toEqual({
      type: 'external',
      external: { url: 'https://cdn.example.com/shoe.png' },
    });
  });

  it('keeps an H1 that isn’t the title', () => {
    expect(types(notionBlocks(blocks, { title: 'Another' }))[1]).toBe('heading_1');
  });

  it('writes images as their linked address when asked to, or when not https', () => {
    const off = notionBlocks(blocks.slice(-1), { images: false });
    expect(types(off)).toEqual(['paragraph']);
    expect(off[0].paragraph.rich_text[1]).toEqual({
      type: 'text',
      text: { content: 'Shoe', link: { url: 'https://cdn.example.com/shoe.png' } },
    });
    const plainHttp = notionBlocks([
      { kind: 'paragraph', runs: [{ text: '', image: 'http://cdn.example.com/a.png' }] },
    ]);
    expect(plainHttp[0].paragraph.rich_text[0].text).toEqual({
      content: 'http://cdn.example.com/a.png',
      link: { url: 'http://cdn.example.com/a.png' },
    });
  });

  it('links only valid web addresses, and keeps any other link’s text', () => {
    const [p] = notionBlocks([
      {
        kind: 'paragraph',
        runs: [
          { text: 'bad', link: 'javascript:alert(1)' },
          { text: ' rel', link: '/pricing' },
          { text: ' mail', link: 'mailto:hi@example.com' },
          { text: ' broken', link: 'https://exa mple.com:99999' },
        ],
      },
    ]);
    expect(p.paragraph.rich_text.every((i) => !i.text.link)).toBe(true);
    expect(p.paragraph.rich_text.map((i) => i.text.content).join('')).toBe('bad rel mail broken');
  });

  it('splits long text, long rich text and long tables to Notion’s limits', () => {
    const long = 'a'.repeat(4500);
    const [p] = notionBlocks([{ kind: 'paragraph', runs: [{ text: long }] }]);
    expect(p.paragraph.rich_text.map((i) => i.text.content.length)).toEqual([2000, 2000, 500]);
    const many = Array.from({ length: 150 }, (_, i) => ({ text: String(i), bold: i % 2 === 0 }));
    const split = notionBlocks([{ kind: 'heading', level: 2, runs: many }]);
    expect(types(split)).toEqual(['heading_2', 'paragraph']);
    expect(split[0].heading_2.rich_text).toHaveLength(100);
    const rows = Array.from({ length: 150 }, (_, i) => ({
      header: i === 0,
      cells: [[{ text: String(i) }]],
    }));
    const tables = notionBlocks([{ kind: 'table', rows }]);
    expect(tables.map((t) => t.table.children.length)).toEqual([100, 50]);
    expect(tables.map((t) => t.table.has_column_header)).toEqual([true, false]);
    const crowded = notionBlocks([{ kind: 'table', rows: [{ header: false, cells: [many] }] }])[0]
      .table.children[0].table_row.cells[0];
    expect(crowded).toHaveLength(100);
  });

  it('turns control characters into spaces', () => {
    const [p] = notionBlocks([{ kind: 'paragraph', runs: [{ text: 'a\u0000b\nc' }] }]);
    expect(p.paragraph.rich_text[0].text.content).toBe('a b c');
  });

  it('groups blocks in requests of at most 100 blocks and 900 elements', () => {
    const many = Array.from({ length: 250 }, (_, i) => ({
      kind: 'paragraph',
      runs: [{ text: String(i) }],
    }));
    expect(requestGroups(notionBlocks(many)).map((g) => g.length)).toEqual([100, 100, 50]);
    const rows = Array.from({ length: 100 }, () => ({ header: false, cells: [[{ text: 'x' }]] }));
    const tables = notionBlocks(Array.from({ length: 10 }, () => ({ kind: 'table', rows })));
    expect(requestGroups(tables).map((g) => g.length)).toEqual([8, 2]);
  });
});

describe('the request body', () => {
  const body = { accountId: 'ca_1', title: 'Page', blocks: [{ kind: 'paragraph', runs: [] }] };

  it('takes the blocks the Word export writes, and refuses anything else', () => {
    expect(notionExportBody.safeParse({ ...body, blocks }).success).toBe(true);
    expect(notionExportBody.safeParse({ ...body, blocks: [] }).success).toBe(false);
    expect(notionExportBody.safeParse({ ...body, title: ' ' }).success).toBe(false);
  });
});

describe('creating the page', () => {
  beforeEach(() => proxy.mockReset());

  it('creates a private workspace page named by the title and links to it', async () => {
    proxy.mockResolvedValueOnce(created);
    const url = await exportNotionPage('ca_1', { title: 'Best running shoes', blocks });
    expect(url).toBe(PAGE);
    expect(proxy).toHaveBeenCalledTimes(1);
    const [account, request] = proxy.mock.calls[0];
    expect(account).toBe('ca_1');
    expect(request).toMatchObject({
      method: 'POST',
      endpoint: 'https://api.notion.com/v1/pages',
      headers: { 'Notion-Version': NOTION_VERSION },
    });
    expect(request.body.parent).toEqual({ type: 'workspace', workspace: true });
    expect(request.body.properties.title.title).toEqual([text('Best running shoes')]);
    expect(request.body.children).toEqual(notionBlocks(blocks, { title: 'Best running shoes' }));
  });

  it('appends the blocks past the first 100, in order', async () => {
    const many = Array.from({ length: 230 }, (_, i) => ({
      kind: 'paragraph',
      runs: [{ text: String(i) }],
    }));
    proxy.mockResolvedValueOnce(created).mockResolvedValue(appended);
    await exportNotionPage('ca_1', { title: 'Long', blocks: many });
    expect(proxy).toHaveBeenCalledTimes(3);
    const [, second] = proxy.mock.calls[1];
    expect(second.method).toBe('PATCH');
    expect(second.endpoint).toBe(`https://api.notion.com/v1/blocks/${PAGE_ID}/children`);
    expect(second.body.children[0].paragraph.rich_text[0].text.content).toBe('100');
    expect(proxy.mock.calls[2][1].body.children).toHaveLength(30);
  });

  it('writes again with images as links when Notion refuses one', async () => {
    proxy.mockResolvedValueOnce(imageRefused).mockResolvedValueOnce(created);
    await exportNotionPage('ca_1', { title: 'Page', blocks });
    expect(proxy).toHaveBeenCalledTimes(2);
    expect(proxy.mock.calls[1][1].body.children).toEqual(
      notionBlocks(blocks, { title: 'Page', images: false }),
    );
  });

  it('moves a page it couldn’t finish to the trash, then fails', async () => {
    const many = Array.from({ length: 150 }, () => ({ kind: 'paragraph', runs: [{ text: 'x' }] }));
    proxy
      .mockResolvedValueOnce(created)
      .mockResolvedValueOnce({ status: 403, data: {} })
      .mockResolvedValueOnce({ status: 200, data: {} });
    await expect(exportNotionPage('ca_1', { title: 'Page', blocks: many })).rejects.toThrow(
      'write failed',
    );
    expect(proxy.mock.calls[2][1]).toMatchObject({
      method: 'PATCH',
      endpoint: `https://api.notion.com/v1/pages/${PAGE_ID}`,
      body: { in_trash: true },
    });
  });

  it('waits once when Notion says to slow down', async () => {
    vi.useFakeTimers();
    proxy.mockResolvedValueOnce(rateLimited).mockResolvedValueOnce(created);
    const sending = exportNotionPage('ca_1', { title: 'Page', blocks: blocks.slice(2, 3) });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await sending).toBe(PAGE);
    vi.useRealTimers();
  });

  it('fails without a page id, and when the page is refused', async () => {
    proxy.mockResolvedValueOnce({ status: 200, data: { id: '../x' } });
    await expect(exportNotionPage('ca_1', { title: 'P', blocks })).rejects.toThrow('create failed');
    proxy.mockResolvedValueOnce({ status: 401, data: {} });
    await expect(exportNotionPage('ca_1', { title: 'P', blocks })).rejects.toThrow('write failed');
  });
});
