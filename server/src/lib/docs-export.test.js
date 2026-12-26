import { beforeEach, describe, expect, it, vi } from 'vitest';
import created from './__fixtures__/google-docs/documents-create.json' with { type: 'json' };
import written from './__fixtures__/google-docs/documents-batch-update.json' with { type: 'json' };
import imageRefused from './__fixtures__/google-docs/documents-batch-update-image-refused.json' with { type: 'json' };

const proxy = vi.fn();
vi.mock('./composio.js', () => ({ proxyRequest: (...args) => proxy(...args) }));

const { docExportBody, docRequests, exportDoc } = await import('./docs-export.js');

/**
 * A small model of a Google Doc's body, as the Docs API counts positions:
 * index 1 is the body's first character, a table takes one position, each
 * row one and each cell one plus its paragraph, an inline image one.
 * Tables are written as T, R and C marks, an image as ■. It applies the
 * requests in order and notes, for each style request, the text it covers
 * at that moment: what Google would style.
 */
function simulate(requests) {
  let doc = '\n';
  const at = (index) => index - 1;
  const styled = [];
  const paragraphs = [];
  const bullets = [];
  for (const request of requests) {
    const [kind, body] = Object.entries(request)[0];
    const slice = (r) => doc.slice(at(r.startIndex), at(r.endIndex));
    switch (kind) {
      case 'insertText':
        doc =
          doc.slice(0, at(body.location.index)) + body.text + doc.slice(at(body.location.index));
        break;
      case 'insertInlineImage':
        doc = doc.slice(0, at(body.location.index)) + '■' + doc.slice(at(body.location.index));
        break;
      case 'insertTable': {
        const table =
          '\nT' +
          Array.from({ length: body.rows }, () => 'R' + 'C\n'.repeat(body.columns)).join('');
        doc = doc.slice(0, at(body.location.index)) + table + doc.slice(at(body.location.index));
        break;
      }
      case 'updateTextStyle':
        if (body.fields !== 'bold,italic,link' || Object.keys(body.textStyle).length) {
          styled.push({ text: slice(body.range), style: body.textStyle });
        }
        break;
      case 'updateParagraphStyle':
        paragraphs.push({ text: slice(body.range), style: body.paragraphStyle.namedStyleType });
        break;
      case 'createParagraphBullets': {
        const text = slice(body.range);
        // Google reads each paragraph's leading tabs as its level, then removes them.
        const lines = text.split('\n');
        bullets.push({
          preset: body.bulletPreset,
          items: lines.slice(0, -1).map((line) => ({
            level: line.match(/^\t*/)[0].length,
            text: line.replace(/^\t*/, ''),
          })),
        });
        doc =
          doc.slice(0, at(body.range.startIndex)) +
          lines.map((line) => line.replace(/^\t*/, '')).join('\n') +
          doc.slice(at(body.range.endIndex));
        break;
      }
      case 'deleteParagraphBullets':
        break;
      default:
        throw new Error('Unexpected request ' + kind);
    }
  }
  return { doc, styled, paragraphs, bullets };
}

const blocks = [
  { kind: 'heading', level: 1, runs: [{ text: 'Best running shoes for flat feet' }] },
  {
    kind: 'paragraph',
    runs: [
      { text: 'Flat feet need ' },
      { text: 'support', bold: true },
      { text: ', see ' },
      { text: 'our test', link: 'https://example.com/test' },
      { text: '.' },
    ],
  },
  { kind: 'heading', level: 2, runs: [{ text: 'What flat feet need' }] },
  { kind: 'item', ordered: false, level: 0, list: 1, n: 1, runs: [{ text: 'Arch support' }] },
  {
    kind: 'item',
    ordered: false,
    level: 1,
    list: 1,
    n: 1,
    runs: [{ text: 'Firm', italics: true }, { text: ' foam' }],
  },
  { kind: 'item', ordered: false, level: 0, list: 1, n: 2, runs: [{ text: 'A stable heel' }] },
  { kind: 'item', ordered: true, level: 0, list: 2, n: 1, runs: [{ text: 'Measure' }] },
  {
    kind: 'table',
    rows: [
      { header: true, cells: [[{ text: 'Shoe' }], [{ text: 'Price' }]] },
      { header: false, cells: [[{ text: 'Model A' }], [{ text: '$140', bold: true }]] },
    ],
  },
  { kind: 'quote', paragraphs: [[{ text: 'Run on' }, { break: true, text: '' }, { text: 'it' }]] },
  {
    kind: 'paragraph',
    runs: [{ text: 'Shoe photo', image: 'https://cdn.example.com/shoe.jpg' }],
  },
];

describe('the blocks as Docs API requests', () => {
  it('writes every block in order, each position landing on its own text', () => {
    const { doc, styled, paragraphs, bullets } = simulate(docRequests(blocks));
    expect(doc).toBe(
      [
        'Best running shoes for flat feet',
        'Flat feet need support, see our test.',
        'What flat feet need',
        'Arch support',
        'Firm foam',
        'A stable heel',
        'Measure',
        // Google's paragraph before a table, then the table's cells.
        '',
        'TRCShoe',
        'CPrice',
        'RCModel A',
        'C$140',
        'Run on\u000bit',
        '■',
        // The empty Doc's own last paragraph.
        '',
        '',
      ].join('\n'),
    );
    expect(styled).toEqual(
      expect.arrayContaining([
        { text: 'support', style: { bold: true, italic: false } },
        {
          text: 'our test',
          style: { bold: false, italic: false, link: { url: 'https://example.com/test' } },
        },
        { text: 'Firm', style: { bold: false, italic: true } },
        { text: 'Shoe', style: { bold: true, italic: false } },
        { text: 'Price', style: { bold: true, italic: false } },
        { text: '$140', style: { bold: true, italic: false } },
        { text: 'Run on', style: { bold: false, italic: true } },
        { text: 'it', style: { bold: false, italic: true } },
      ]),
    );
    expect(paragraphs).toEqual(
      expect.arrayContaining([
        { text: 'Best running shoes for flat feet\n', style: 'HEADING_1' },
        { text: 'What flat feet need\n', style: 'HEADING_2' },
        { text: 'Flat feet need support, see our test.\n', style: 'NORMAL_TEXT' },
      ]),
    );
    expect(bullets).toEqual([
      { preset: 'NUMBERED_DECIMAL_ALPHA_ROMAN', items: [{ level: 0, text: 'Measure' }] },
      {
        preset: 'BULLET_DISC_CIRCLE_SQUARE',
        items: [
          { level: 0, text: 'Arch support' },
          { level: 1, text: 'Firm foam' },
          { level: 0, text: 'A stable heel' },
        ],
      },
    ]);
  });

  it('resets every cell of a table, which takes the style of the block below it', () => {
    const table = {
      kind: 'table',
      rows: [
        { header: false, cells: [[{ text: 'Meta title' }], [{ text: 'Best shoes' }]] },
        { header: false, cells: [[{ text: 'Slug' }], [{ text: 'best-shoes' }]] },
      ],
    };
    const heading = { kind: 'heading', level: 1, runs: [{ text: 'Best shoes' }] };
    const requests = docRequests([table, heading]);
    const inserted = requests.findIndex((request) => request.insertTable);
    // Google's paragraph before the table and all four cells, before any is filled.
    const { paragraphs } = simulate(requests);
    expect(paragraphs.at(-1)).toEqual({ text: '\nTRC\nC\nRC\nC\n', style: 'NORMAL_TEXT' });
    const reset = requests.slice(inserted + 1, inserted + 4);
    expect(reset.map((request) => Object.keys(request)[0])).toEqual([
      'updateParagraphStyle',
      'deleteParagraphBullets',
      'updateTextStyle',
    ]);
    for (const request of reset) {
      expect(Object.values(request)[0].range).toEqual({ startIndex: 1, endIndex: 13 });
    }
    // Every text style, the size Google writes on the cells too: named fields left it.
    expect(reset[2].updateTextStyle).toMatchObject({ textStyle: {}, fields: '*' });
    // Each cell's text again, once it is written.
    for (const [i, request] of requests.entries()) {
      if (i <= inserted || !request.insertText) continue;
      const { location, text } = request.insertText;
      expect(requests[i + 1].updateTextStyle).toEqual({
        range: { startIndex: location.index, endIndex: location.index + text.length },
        textStyle: {},
        fields: '*',
      });
    }
  });

  it('asks Google to fetch only https images, else writes the linked address', () => {
    const requests = docRequests([
      { kind: 'paragraph', runs: [{ text: 'a', image: 'http://insecure.example/a.png' }] },
      { kind: 'paragraph', runs: [{ text: '', image: 'https://cdn.example.com/b.png' }] },
    ]);
    expect(requests.filter((r) => r.insertInlineImage)).toEqual([
      { insertInlineImage: { location: { index: 1 }, uri: 'https://cdn.example.com/b.png' } },
    ]);
    const { doc, styled } = simulate(requests);
    expect(doc).toBe('a\n■\n\n');
    expect(styled).toContainEqual({
      text: 'a',
      style: { bold: false, italic: false, link: { url: 'http://insecure.example/a.png' } },
    });
  });

  it('writes images as their links when asked to', () => {
    const requests = docRequests(blocks, { images: false });
    expect(requests.some((r) => r.insertInlineImage)).toBe(false);
    const { doc, styled } = simulate(requests);
    expect(doc).toContain('\nShoe photo\n');
    expect(styled).toContainEqual({
      text: 'Shoe photo',
      style: { bold: false, italic: false, link: { url: 'https://cdn.example.com/shoe.jpg' } },
    });
  });

  it('keeps an image in a list item and a table cell inside the bullets and the cell', () => {
    const { doc, bullets } = simulate(
      docRequests([
        {
          kind: 'item',
          ordered: false,
          level: 1,
          list: 1,
          n: 1,
          runs: [
            { text: 'x' },
            { text: 'pic', image: 'https://cdn.example.com/p.png' },
            { text: 'y' },
          ],
        },
        {
          kind: 'table',
          rows: [
            { header: false, cells: [[{ text: 'k', image: 'https://cdn.example.com/k.png' }]] },
          ],
        },
      ]),
    );
    expect(bullets[0].items).toEqual([{ level: 1, text: 'x■y' }]);
    expect(doc).toBe('x■y\n\nTRC■\n\n');
  });

  it('drops control characters Google refuses', () => {
    const { doc } = simulate(docRequests([{ kind: 'paragraph', runs: [{ text: 'a\u0007b\nc' }] }]));
    expect(doc).toBe('a b c\n\n');
  });
});

describe('the request body', () => {
  const body = { accountId: 'ca_1', title: 'Doc', blocks: [{ kind: 'paragraph', runs: [] }] };

  it('takes the blocks the Word export writes', () => {
    expect(docExportBody.safeParse({ ...body, blocks }).success).toBe(true);
  });

  it('refuses unknown blocks, an empty title and no blocks', () => {
    expect(
      docExportBody.safeParse({ ...body, blocks: [{ kind: 'html', html: '<b>' }] }).success,
    ).toBe(false);
    expect(docExportBody.safeParse({ ...body, title: ' ' }).success).toBe(false);
    expect(docExportBody.safeParse({ ...body, blocks: [] }).success).toBe(false);
  });

  it('links only web and e-mail addresses, and keeps any other link’s text', () => {
    const { doc, styled } = simulate(
      docRequests([
        {
          kind: 'paragraph',
          runs: [
            { text: 'bad', link: 'javascript:alert(1)' },
            { text: ' rel', link: '/pricing' },
            { text: ' mail', link: 'mailto:hi@example.com' },
          ],
        },
      ]),
    );
    expect(doc).toBe('bad rel mail\n\n');
    expect(styled).toEqual([
      {
        text: ' mail',
        style: { bold: false, italic: false, link: { url: 'mailto:hi@example.com' } },
      },
    ]);
  });
});

describe('creating the Doc', () => {
  beforeEach(() => proxy.mockReset());

  it('creates a Doc named by the title, writes it in one batch, and links to it', async () => {
    proxy.mockResolvedValueOnce(created).mockResolvedValueOnce(written);
    const url = await exportDoc('ca_1', { title: 'Best running shoes', blocks });
    expect(url).toBe(
      'https://docs.google.com/document/d/1Fixture-Doc_Id0123456789abcdefghijklmnopq/edit',
    );
    expect(proxy.mock.calls[0]).toEqual([
      'ca_1',
      {
        method: 'POST',
        endpoint: 'https://docs.googleapis.com/v1/documents',
        body: { title: 'Best running shoes' },
      },
    ]);
    const [account, write] = proxy.mock.calls[1];
    expect(account).toBe('ca_1');
    expect(write.endpoint).toBe(
      'https://docs.googleapis.com/v1/documents/1Fixture-Doc_Id0123456789abcdefghijklmnopq:batchUpdate',
    );
    expect(write.body.requests).toEqual(docRequests(blocks));
  });

  it('writes again with images as links when Google can’t fetch one', async () => {
    proxy
      .mockResolvedValueOnce(created)
      .mockResolvedValueOnce(imageRefused)
      .mockResolvedValueOnce(written);
    await exportDoc('ca_1', { title: 'Doc', blocks });
    expect(proxy).toHaveBeenCalledTimes(3);
    expect(proxy.mock.calls[2][1].body.requests).toEqual(docRequests(blocks, { images: false }));
  });

  it('fails without a Doc id, and when the write is refused', async () => {
    proxy.mockResolvedValueOnce({ status: 200, data: { documentId: '../x' } });
    await expect(exportDoc('ca_1', { title: 'Doc', blocks })).rejects.toThrow('create failed');
    proxy.mockResolvedValueOnce(created).mockResolvedValueOnce({ status: 403, data: {} });
    await expect(exportDoc('ca_1', { title: 'Doc', blocks })).rejects.toThrow('write failed');
    expect(proxy).toHaveBeenCalledTimes(3);
  });
});
