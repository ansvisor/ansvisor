// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { FeedReport, ProblemKind } from './check';
import { FeedFileError, csvReader, jsonlReader, xmlReader, type FeedReader } from './records';
import { checkFeedFile } from './read-file';
import { SAMPLE_FEED, SAMPLE_NAME } from './sample';
import type { RequiredField } from './schema';
import { checkAvailability, checkPrice, countriesOf, isWebAddress } from './values';

/** The free feed checker (#3857): reading a file in the browser, and OpenAI's rules. */

const HEADER =
  'item_id,title,description,url,brand,seller_name,image_url,availability,price,target_countries';
const good = (id: string, changes: Partial<Record<string, string>> = {}) =>
  HEADER.split(',')
    .map(
      (name) =>
        changes[name] ??
        {
          item_id: id,
          title: `Boot ${id}`,
          description: 'A boot.',
          url: `https://shop.example/${id}`,
          brand: 'Trail',
          seller_name: 'Trail Shop',
          image_url: `https://shop.example/${id}.jpg`,
          availability: 'in_stock',
          price: '79.00 USD',
          target_countries: 'US',
        }[name],
    )
    .join(',');
const check = async (text: string | Uint8Array<ArrayBuffer>, name = 'feed.csv') =>
  (await checkFeedFile(new Blob([text]), name))!;
const csv = (...rows: string[]) => check([HEADER, ...rows].join('\n'));
const find = (report: FeedReport, kind: ProblemKind, field?: RequiredField) =>
  report.problems.find((p) => p.kind === kind && (!field || p.field === field));
const problemOf = async (text: string | Uint8Array<ArrayBuffer>, name?: string) => {
  try {
    await check(text, name);
  } catch (err) {
    if (err instanceof FeedFileError) return err.problem;
    throw err;
  }
  return null;
};

describe('reading a file a piece at a time', () => {
  const inPieces = (reader: FeedReader, text: string, size: number) => {
    const out = [];
    for (let i = 0; i < text.length; i += size) out.push(...reader.push(text.slice(i, i + size)));
    out.push(...reader.end());
    return out.map(({ row, fields }) => [row, Object.fromEntries(fields)]);
  };

  it('reads the same rows wherever the pieces are cut', () => {
    const text = 'id,title\r\n1,"A ""big"", red\r\nboot"\r\n\r\n2,Mug\r\n3,"x"';
    const whole = inPieces(csvReader(','), text, 1e6);
    expect(whole).toEqual([
      [2, { id: '1', title: 'A "big", red\r\nboot' }],
      [4, { id: '2', title: 'Mug' }],
      [5, { id: '3', title: 'x' }],
    ]);
    for (const size of [1, 2, 3, 7]) expect(inPieces(csvReader(','), text, size)).toEqual(whole);

    const jsonl = '{"item_id":"1","target_countries":["US","CA"]}\n\n{"item_id":2}';
    const lines = [
      [1, { item_id: '1', target_countries: ['US', 'CA'] }],
      [3, { item_id: '2' }],
    ];
    for (const size of [1, 5, 1e6]) expect(inPieces(jsonlReader(), jsonl, size)).toEqual(lines);

    const xml =
      '<rss><channel><title>Shop</title><item><g:id>1</g:id><title><![CDATA[A & <b>]]></title><description>x &amp; y &#39;z&#39;</description><g:shipping><g:price>5 USD</g:price></g:shipping><g:price>79 USD</g:price></item><item><g:id>2</g:id></item></channel></rss>';
    const items = [
      [
        1,
        { id: '1', title: 'A & <b>', description: "x & y 'z'", shipping: '5 USD', price: '79 USD' },
      ],
      [2, { id: '2' }],
    ];
    for (const size of [1, 9, 1e6]) expect(inPieces(xmlReader('item'), xml, size)).toEqual(items);
    expect(
      inPieces(
        xmlReader('entry'),
        '<feed><entry><link rel="self" href="https://a.example/x"/><link href="https://a.example/b?c=1&amp;d=2"/></entry></feed>',
        1e6,
      ),
    ).toEqual([[1, { link: 'https://a.example/b?c=1&d=2' }]]);
  });

  it('reads every format, and counts as it goes', async () => {
    const tabs = await check([HEADER, good('1')].join('\n').replaceAll(',', '\t'), 'feed.tsv');
    expect(tabs).toMatchObject({ format: 'tsv', products: 1, problems: [] });
    const semicolons = await check([HEADER, good('1')].join('\n').replaceAll(',', ';'));
    expect(semicolons).toMatchObject({ format: 'csv', products: 1, problems: [] });
    const onProgress = vi.fn();
    const many = [HEADER, ...Array.from({ length: 6000 }, (_, i) => good(String(i)))].join('\n');
    const report = await checkFeedFile(new Blob([many]), 'feed.csv', { onProgress });
    expect(report).toMatchObject({ products: 6000, problems: [], wrong: 0 });
    expect(onProgress.mock.calls.length).toBeGreaterThan(1);
    expect(onProgress.mock.lastCall![0].read).toBe(1);
  });

  it('keeps a letter whose bytes fall in two pieces, and stops when asked', async () => {
    const pad = 'x'.repeat(256 * 1024 - HEADER.length - 2 - 'ü'.length);
    const report = await check(`${HEADER}\n${pad}ü${good('1')}`);
    expect(report.products).toBe(1);
    const stop = new AbortController();
    stop.abort();
    expect(
      await checkFeedFile(new Blob([SAMPLE_FEED]), 'f.csv', { signal: stop.signal }),
    ).toBeNull();
  });

  it('says what is wrong with a file that is not a feed', async () => {
    const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]);
    expect(await problemOf(zip, 'Products.XLSX')).toBe('excel');
    expect(await problemOf(zip, 'feed.zip')).toBe('compressed');
    expect(await problemOf(new Uint8Array([0x1f, 0x8b, 8, 0]), 'feed.csv.gz')).toBe('compressed');
    expect(await problemOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'old.xls')).toBe('excel');
    expect(await problemOf(new Uint8Array([0x69, 0x64, 0x2c, 0xfc, 0x0a, 0x31]))).toBe('encoding');
    expect(await problemOf('')).toBe('empty');
    expect(await problemOf(' \n ')).toBe('empty');
    expect(await problemOf(HEADER)).toBe('empty');
    expect(await problemOf('[{"item_id":"1"}]', 'feed.json')).toBe('jsonArray');
    expect(await problemOf('<html><body>x</body></html>')).toBe('notFeed');
    expect(await problemOf('name of friend,phone\nAda,1')).toBe('notFeed');
  });
});

describe('the values', () => {
  it.each([
    ['79.99 USD', null, null, 'USD'],
    ['79 EUR', null, null, 'EUR'],
    ['79.99', 'noCurrency', null, null],
    ['18,90', 'noCurrency', null, null],
    ['79.99 usd', 'format', '79.99 USD', 'USD'],
    ['USD 79.99', 'format', '79.99 USD', 'USD'],
    ['79.99USD', 'format', '79.99 USD', 'USD'],
    ['€18,90', 'format', '18.90 EUR', 'EUR'],
    ['1,299.00 USD', 'format', '1299.00 USD', 'USD'],
    ['1.299,00 EUR', 'format', '1299.00 EUR', 'EUR'],
    // Twelve hundred, or one and a bit: not ours to say.
    ['1,299 USD', 'format', null, 'USD'],
    // Many countries use a dollar.
    ['$79.99', 'format', null, null],
    ['0 USD', 'format', null, 'USD'],
    ['-5 USD', 'format', null, 'USD'],
    ['79.99 XYZ', 'format', null, null],
    ['ask us', 'format', null, null],
  ])('price %s', (raw, problem, meant, currency) => {
    expect(checkPrice(raw)).toEqual({ problem, meant, currency });
  });

  it('knows the stock words, and what another way of writing them means', () => {
    expect(checkAvailability('in_stock')).toBeNull();
    expect(checkAvailability('in stock')).toEqual({ meant: 'in_stock' });
    expect(checkAvailability('Preorder')).toEqual({ meant: 'pre_order' });
    expect(checkAvailability('yes')).toEqual({ meant: null });
  });

  it('takes whole addresses only', () => {
    expect(isWebAddress('https://shop.example/a?b=1')).toBe(true);
    for (const bad of ['/a', 'www.shop.example', 'ftp://a.example', 'https://', 'https://a b.c']) {
      expect(isWebAddress(bad), bad).toBe(false);
    }
  });

  it('reads the countries as written, like the server does for a connected feed', () => {
    expect(countriesOf('["US","CA"]')).toEqual(['US', 'CA']);
    expect(countriesOf('US, CA;MX|us')).toEqual(['US', 'CA', 'MX', 'us']);
    expect(countriesOf(['US', 'US'])).toEqual(['US']);
    expect(countriesOf('[]')).toEqual([]);
    expect(countriesOf(undefined)).toEqual([]);
  });
});

describe('the report', () => {
  it('finds nothing in a feed that has everything', async () => {
    expect(await csv(good('1'), good('2'))).toEqual({
      format: 'csv',
      products: 2,
      problems: [],
      wrong: 0,
      toCheck: 0,
    });
  });

  it('puts a field no product has under the whole file, and one some lack under products', async () => {
    const report = await csv(
      good('1', { seller_name: '', brand: '' }),
      good('2', { seller_name: '' }),
      good('3', { seller_name: ' ' }),
    );
    expect(find(report, 'missing', 'seller_name')).toMatchObject({ scope: 'file', products: 3 });
    expect(find(report, 'missing', 'brand')).toMatchObject({ scope: 'products', products: 1 });
    expect(report.wrong).toBe(1);
  });

  it("reads Google's names, and says what OpenAI calls them", async () => {
    const report = await check(
      'id,title,description,link,brand,seller_name,image_link,availability,price,target_countries\n' +
        good('1'),
    );
    expect(report.problems).toHaveLength(0 + 1);
    expect(report.problems[0]).toMatchObject({ kind: 'rename', scope: 'file' });
    expect(report.problems[0].names).toEqual([
      { from: 'link', to: 'url' },
      { from: 'image_link', to: 'image_url' },
    ]);
    // Beside OpenAI's own name, another column is just another column.
    const both = await check(`${HEADER},link\n${good('1')},https://shop.example/1`);
    expect(both.problems).toEqual([]);
  });

  it('says XML is not a format OpenAI takes, and still checks it', async () => {
    const report = await check(
      '<?xml version="1.0"?><rss><channel><item><g:id>1</g:id><title>Boot</title><link>https://shop.example/1</link></item></channel></rss>',
      'feed.xml',
    );
    expect(report.problems[0]).toMatchObject({ kind: 'format', scope: 'file' });
    expect(find(report, 'missing', 'price')).toMatchObject({ scope: 'file' });
  });

  it('uses the shared country rules, with the right code beside a wrong one', async () => {
    const report = await csv(
      good('1', { target_countries: 'UK' }),
      good('2', { target_countries: 'us;EU' }),
      good('3', { target_countries: 'DE' }),
      good('4', { target_countries: '' }),
    );
    const country = find(report, 'country')!;
    expect(country.items.map(({ row, found, meant }) => [row, found, meant])).toEqual([
      [2, 'UK', 'GB'],
      [3, 'us, EU', null],
    ]);
    expect(find(report, 'currency')).toMatchObject({ scope: 'check', products: 1 });
    expect(find(report, 'currency')!.items[0]).toMatchObject({
      found: '79.00 USD',
      countries: ['DE'],
    });
    expect(find(report, 'missing', 'target_countries')).toMatchObject({ products: 1 });
    expect(report).toMatchObject({ wrong: 3, toCheck: 1 });
  });

  it('counts a product with several problems once, and a line it cannot read', async () => {
    const report = await check(
      '{"item_id":"1","title":"Boot","url":"/x","price":"5","availability":"yes"}\n{oops\n',
      'feed.jsonl',
    );
    expect(report).toMatchObject({ format: 'jsonl', products: 2, wrong: 2 });
    expect(find(report, 'unreadable')!.items[0].row).toBe(2);
  });

  it('shows the example with one of each', async () => {
    const report = await check(SAMPLE_FEED, SAMPLE_NAME);
    expect(report.products).toBe(7);
    expect(report.problems.map((p) => `${p.scope}:${p.kind}:${p.field ?? ''}`)).toEqual([
      'file:missing:seller_name',
      'file:rename:',
      'products:missing:description',
      'products:missing:target_countries',
      'products:repeatedId:item_id',
      'products:noCurrency:price',
      'products:availability:availability',
      'products:address:url',
      'products:country:target_countries',
      'check:currency:price',
    ]);
    expect(report).toMatchObject({ wrong: 5, toCheck: 1 });
  });
});
