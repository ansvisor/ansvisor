import { readFileSync } from 'fs';
import { gzipSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import {
  LogTooLargeError,
  LogUnreadableError,
  MAX_INFLATED_BYTES,
  MAX_LOG_LINES,
  readFastlyBody,
  readJsonLinesBody,
  readLogpushBody,
  readAkamaiBody,
  readCloudFrontBody,
  readNetlifyBody,
  readSenderBody,
  readUploadBody,
  readVercelBody,
  readWorkerBody,
} from './bot-log-formats.js';

/** What each AI-bot sender posts (AT-010, spec §6.1), read into one request shape. */

const logpushLine = (over = {}) =>
  JSON.stringify({
    ClientRequestUserAgent: 'Mozilla/5.0; compatible; GPTBot/1.2',
    ClientIP: '20.171.206.9',
    ClientRequestHost: 'acme.example',
    ClientRequestURI: '/menu?x=1',
    EdgeResponseStatus: 200,
    EdgeStartTimestamp: 1792400000000000000,
    ClientCountry: 'us',
    ...over,
  });

describe('readLogpushBody', () => {
  it('reads the http_requests fields, in any timestamp format', async () => {
    const text = [
      logpushLine(),
      logpushLine({ EdgeStartTimestamp: 1792400000 }),
      logpushLine({ EdgeStartTimestamp: '2026-10-19T09:00:00Z' }),
      '{not json',
      '',
    ].join('\n');
    const { records, requests } = await readLogpushBody(text);
    expect(records).toBe(3);
    expect(requests[0]).toEqual({
      userAgent: 'Mozilla/5.0; compatible; GPTBot/1.2',
      ip: '20.171.206.9',
      url: 'https://acme.example/menu?x=1',
      status: 200,
      at: '2026-10-19T08:53:20.000Z',
      country: 'us',
    });
    expect(requests[1].at).toBe('2026-10-19T08:53:20.000Z');
    expect(requests[2].at).toBe('2026-10-19T09:00:00.000Z');
  });

  it("reads Logpush's gzipped test upload as no requests", async () => {
    const parsed = await readSenderBody('cloudflare_logpush', gzipSync('{"content":"tests"}'));
    expect(parsed).toEqual({ records: 1, requests: [] });
  });

  it('opens a gzipped file by its magic bytes', async () => {
    const parsed = await readSenderBody(
      'cloudflare_logpush',
      gzipSync(`${logpushLine()}\n${logpushLine()}`),
    );
    expect(parsed.requests).toHaveLength(2);
  });
});

describe('readVercelBody', () => {
  const entry = (over = {}) => ({
    id: '1',
    source: 'static',
    host: 'acme.vercel.app',
    timestamp: 1792400000000,
    proxy: {
      timestamp: 1792400000500,
      method: 'GET',
      host: 'acme.example',
      path: '/gifts?ref=a',
      userAgent: ['Mozilla/5.0 (compatible; ClaudeBot/1.0)'],
      statusCode: 200,
      clientIp: '160.79.104.10',
      region: 'fra1',
    },
    ...over,
  });

  it('reads the request logs of a JSON array or NDJSON, and skips the rest', async () => {
    const build = { id: '2', source: 'build', message: 'Build completed' };
    const fromArray = await readVercelBody(JSON.stringify([entry(), build]));
    expect(fromArray.records).toBe(2);
    expect(fromArray.requests).toEqual([
      {
        userAgent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0)',
        ip: '160.79.104.10',
        url: 'https://acme.example/gifts?ref=a',
        status: 200,
        at: '2026-10-19T08:53:20.500Z',
        country: null,
      },
    ]);
    const fromLines = await readVercelBody(`${JSON.stringify(entry())}\n${JSON.stringify(build)}`);
    expect(fromLines).toEqual(fromArray);
  });
});

describe('readFastlyBody (#2164)', () => {
  it('reads Fastly JSON lines and arrays into the shared request shape', async () => {
    const lines = fixture('fastly.jsonl');
    const parsed = await readFastlyBody(lines);
    expect(parsed.records).toBe(2);
    expect(parsed.requests).toEqual([
      {
        userAgent: expect.stringContaining('GPTBot/1.2'),
        ip: '20.171.206.9',
        url: 'https://acme.example/pricing?from=fastly',
        status: 200,
        at: new Date(1792400000 * 1000).toISOString(),
        country: 'US',
      },
      {
        userAgent: 'Mozilla/5.0 Chrome/129',
        ip: '203.0.113.9',
        url: 'https://acme.example/about',
        status: 404,
        at: new Date(1792400001 * 1000).toISOString(),
        country: 'GB',
      },
    ]);
    expect(await readFastlyBody(JSON.stringify([JSON.parse(lines.split('\n')[0])]))).toMatchObject({
      records: 1,
      requests: [expect.objectContaining({ ip: '20.171.206.9' })],
    });
    const throughReader = await readSenderBody('fastly_log_stream', Buffer.from(lines));
    expect(throughReader.requests).toHaveLength(2);
  });

  it('drops Fastly records without a readable timestamp', async () => {
    const parsed = await readFastlyBody(
      JSON.stringify({
        timestamp: 'not-a-time',
        client_ip: '1.2.3.4',
        request_user_agent: 'GPTBot',
        url: '/',
        response_status: 200,
      }),
    );
    expect(parsed).toEqual({ records: 1, requests: [] });
  });
});

describe('Netlify log drain', () => {
  it('reads NDJSON drain records, and drops a record without a readable time', async () => {
    const lines = [
      JSON.stringify({
        client_ip: '20.171.206.9',
        user_agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
        url: 'https://acme.example/pricing',
        status_code: 200,
        timestamp: '2026-11-06T09:15:02.831Z',
        country: 'US',
      }),
      JSON.stringify({
        client_ip: '203.0.113.9',
        user_agent: 'Mozilla/5.0 Chrome/129',
        url: '/about',
        status_code: 404,
        timestamp: 'not-a-time',
      }),
    ].join('\n');
    const parsed = await readNetlifyBody(lines);
    expect(parsed).toEqual({
      records: 2,
      requests: [
        {
          userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
          ip: '20.171.206.9',
          url: 'https://acme.example/pricing',
          status: 200,
          at: '2026-11-06T09:15:02.831Z',
          country: 'US',
        },
      ],
    });
    const throughReader = await readSenderBody('netlify_log_drain', Buffer.from(lines));
    expect(throughReader.requests).toHaveLength(1);
  });
});

describe('Akamai DataStream 2 (#2165)', () => {
  it('reads JSON log lines: decodes the user agent, joins host, path and query, and drops a record without a time', async () => {
    const lines = [
      JSON.stringify({
        version: '1',
        reqTimeSec: '1794990000',
        cliIP: '20.171.206.9',
        UA: 'Mozilla%2F5.0+AppleWebKit%2F537.36+%28KHTML%2C+like+Gecko%3B+compatible%3B+GPTBot%2F1.2%29',
        reqHost: 'acme.example',
        reqPath: 'pricing/plans',
        queryStr: 'ref=nav',
        statusCode: '200',
        country: 'US',
      }),
      JSON.stringify({
        reqTimeSec: '1794990061.25',
        cliIP: '203.0.113.9',
        UA: 'Mozilla%2F5.0+Chrome%2F129',
        reqPath: '/about',
        statusCode: '404',
      }),
      JSON.stringify({ reqTimeSec: '-', cliIP: '203.0.113.10', UA: 'curl%2F8.0', reqPath: '/' }),
      JSON.stringify({ version: '1', streamId: '58736' }),
    ].join('\n');
    const parsed = await readAkamaiBody(lines);
    expect(parsed).toEqual({
      records: 4,
      requests: [
        {
          userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
          ip: '20.171.206.9',
          url: 'https://acme.example/pricing/plans?ref=nav',
          status: 200,
          at: '2026-11-18T08:20:00.000Z',
          country: 'US',
        },
        {
          userAgent: 'Mozilla/5.0 Chrome/129',
          ip: '203.0.113.9',
          url: '/about',
          status: 404,
          at: '2026-11-18T08:21:01.250Z',
          country: undefined,
        },
      ],
    });
    const throughReader = await readSenderBody('akamai_datastream', Buffer.from(lines));
    expect(throughReader.requests).toHaveLength(2);
  });

  it('keeps a user agent with a malformed escape as sent, with its plus signs as spaces', async () => {
    const parsed = await readAkamaiBody(
      JSON.stringify({ reqTimeSec: '1794990000', cliIP: '1.1.1.1', UA: 'Bot+100%', reqPath: '/' }),
    );
    expect(parsed.requests[0].userAgent).toBe('Bot 100%');
  });
});

describe('readWorkerBody and unknown kinds', () => {
  it("reads a Worker's batch, and nothing from a malformed body or an unknown kind", async () => {
    expect(readWorkerBody('{"requests":[{"ip":"1.1.1.1"}]}')).toEqual({
      records: 1,
      requests: [{ ip: '1.1.1.1' }],
    });
    expect(readWorkerBody('{bad')).toEqual({ records: 0, requests: [] });
    expect(await readSenderBody('ftp', Buffer.from('x'))).toEqual({ records: 0, requests: [] });
    expect(await readSenderBody('vercel_drain', Buffer.alloc(0))).toEqual({
      records: 0,
      requests: [],
    });
  });
});

describe('a large or odd file', () => {
  it("doesn't read a file past its line or size limit", async () => {
    const lines = Array.from({ length: MAX_LOG_LINES + 1 }, () => '{}').join('\n');
    await expect(readLogpushBody(lines)).rejects.toBeInstanceOf(LogTooLargeError);
    // A small gzip that opens past the limit.
    const bomb = gzipSync(Buffer.alloc(MAX_INFLATED_BYTES + 1, 0x20));
    await expect(readSenderBody('cloudflare_logpush', bomb)).rejects.toBeInstanceOf(
      LogTooLargeError,
    );
  });

  it('reads a file at the line limit, a slice at a time', async () => {
    const lines = Array.from({ length: MAX_LOG_LINES }, () => logpushLine()).join('\n');
    const parsed = await readLogpushBody(lines);
    expect(parsed.records).toBe(MAX_LOG_LINES);
    expect(parsed.requests).toHaveLength(MAX_LOG_LINES);
  });

  it('drops a line whose time is unreadable, not the file', async () => {
    const parsed = await readLogpushBody(
      [logpushLine(), logpushLine({ EdgeStartTimestamp: 1e30 })].join('\n'),
    );
    expect(parsed.records).toBe(2);
    expect(parsed.requests).toHaveLength(1);
    const vercel = await readVercelBody(
      JSON.stringify([
        { proxy: { clientIp: '1.2.3.4', userAgent: ['GPTBot'], path: '/', timestamp: 'never' } },
      ]),
    );
    expect(vercel).toEqual({ records: 1, requests: [] });
  });
});

/** A fixture of each format a person can send or upload (#2170). */
const fixture = (name) =>
  readFileSync(new URL(`./__fixtures__/bot-logs/${name}`, import.meta.url), 'utf8');

describe('readJsonLinesBody (a generic webhook, #2170)', () => {
  it('reads the documented fields: a full address, or a host and path, and any time format', async () => {
    const { records, requests } = await readJsonLinesBody(fixture('log-lines.jsonl'));
    expect(records).toBe(3);
    expect(requests).toEqual([
      {
        userAgent: expect.stringContaining('PerplexityBot'),
        ip: '52.6.40.1',
        url: 'https://www.acme.example/pricing',
        status: 200,
        at: '2026-11-04T09:20:00.000Z',
        country: 'us',
      },
      {
        userAgent: expect.stringContaining('ClaudeBot'),
        ip: '160.79.104.10',
        url: 'https://www.acme.example/blog/cold-brew',
        status: 200,
        at: new Date(1793783000 * 1000).toISOString(),
        country: undefined,
      },
      {
        userAgent: 'Mozilla/5.0',
        ip: '203.0.113.9',
        url: '/about',
        status: 301,
        at: new Date(1793783000123).toISOString(),
        country: undefined,
      },
    ]);
  });

  it("is what a log_webhook connection's body reads as", async () => {
    const body = Buffer.from(fixture('log-lines.jsonl'));
    expect((await readSenderBody('log_webhook', body)).requests).toHaveLength(3);
  });
});

describe('readUploadBody (an uploaded access log, #2170)', () => {
  it('reads the combined log format: address, path, status, user agent and time with its offset', async () => {
    const { records, requests } = await readUploadBody(fixture('combined-log.txt'));
    expect(records).toBe(4);
    expect(requests).toEqual([
      {
        userAgent: expect.stringContaining('GPTBot/1.2'),
        ip: '20.171.207.12',
        url: '/blog/cold-brew',
        status: '200',
        at: '2026-11-04T09:15:02.000Z',
        country: null,
      },
      {
        userAgent: expect.stringContaining('Googlebot'),
        ip: '66.249.66.1',
        url: '/pricing',
        status: '200',
        at: '2026-11-04T09:15:40.000Z',
        country: null,
      },
      {
        userAgent: expect.stringContaining('Safari'),
        ip: '198.51.100.7',
        url: '/blog/cold-brew?ref=x',
        status: '304',
        at: '2026-11-04T09:01:09.000Z',
        country: null,
      },
    ]);
  });

  it('counts the common log format, which names no user agent, but finds no bot in it', async () => {
    expect(await readUploadBody(fixture('common-log.txt'))).toEqual({ records: 2, requests: [] });
  });

  it('takes JSON lines too, mixed with log lines, and a gzipped file', async () => {
    const mixed = `${fixture('combined-log.txt')}${fixture('log-lines.jsonl')}`;
    expect((await readUploadBody(mixed)).requests).toHaveLength(6);
    const gzipped = gzipSync(Buffer.from(fixture('combined-log.txt')));
    expect((await readSenderBody('log_upload', gzipped)).requests).toHaveLength(3);
  });

  it('refuses a file with no line it reads, another kind of file, so it is never counted', async () => {
    await expect(readUploadBody('%PDF-1.7\nnot a log\r\n')).rejects.toBeInstanceOf(
      LogUnreadableError,
    );
    // One line in a format it reads is enough: the rest are counted and left out.
    expect((await readUploadBody(`not a log\n${fixture('common-log.txt')}`)).records).toBe(3);
  });

  it('reads Windows line endings', async () => {
    const crlf = fixture('combined-log.txt').replace(/\n/g, '\r\n');
    expect((await readUploadBody(crlf)).requests).toHaveLength(3);
  });

  it('refuses a file past the lines it reads', async () => {
    const line = `${fixture('common-log.txt').split('\n')[0]}\n`;
    await expect(readUploadBody(line.repeat(MAX_LOG_LINES + 1))).rejects.toBeInstanceOf(
      LogTooLargeError,
    );
  });

  it('reads IIS W3C extended logs using #Fields: headers and decodes + in user agents (#3456)', async () => {
    const { records, requests } = await readUploadBody(fixture('iis-w3c.txt'));
    expect(records).toBe(11);
    expect(requests).toEqual([
      {
        userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
        ip: '203.0.113.10',
        url: 'https://example.com/pricing?ref=ai',
        status: 200,
        at: '2026-11-04T09:15:02.000Z',
        country: null,
      },
      {
        userAgent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0)',
        ip: '203.0.113.11',
        url: '/about',
        status: 404,
        at: '2026-11-04T09:16:10.000Z',
        country: null,
      },
      {
        userAgent: 'PerplexityBot/1.0 (test)',
        ip: '203.0.113.15',
        url: 'https://www.example.com/docs',
        status: 201,
        at: '2026-11-04T09:18:00.000Z',
        country: null,
      },
    ]);
    const throughReader = await readSenderBody(
      'log_upload',
      gzipSync(Buffer.from(fixture('iis-w3c.txt'))),
    );
    expect(throughReader.requests).toHaveLength(3);
  });

  it('reads IIS W3C logs with Windows CRLF line endings (#3456)', async () => {
    const crlf = fixture('iis-w3c.txt').replace(/\n/g, '\r\n');
    expect((await readUploadBody(crlf)).requests).toHaveLength(3);
  });

  it('refuses an IIS W3C file with only header comments and no data lines (#3456)', async () => {
    const headerOnly =
      '#Software: Microsoft Internet Information Services 10.0\n#Fields: date time c-ip\n';
    await expect(readUploadBody(headerOnly)).rejects.toBeInstanceOf(LogUnreadableError);
  });

  it('reads Caddy JSON access logs with fractional epoch timestamps (#3456)', async () => {
    const { records, requests } = await readUploadBody(fixture('caddy.jsonl'));
    expect(records).toBe(6);
    expect(requests).toEqual([
      {
        userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.2)',
        ip: '203.0.113.20',
        url: 'https://example.com/pricing?ref=ai',
        status: 200,
        at: new Date(1793783702.125 * 1000).toISOString(),
        country: null,
      },
      {
        userAgent: 'Mozilla/5.0 (compatible; ClaudeBot/1.0)',
        ip: '203.0.113.21',
        url: '/about',
        status: 404,
        at: new Date(1793783760.5 * 1000).toISOString(),
        country: null,
      },
    ]);
    const throughReader = await readSenderBody('log_upload', Buffer.from(fixture('caddy.jsonl')));
    expect(throughReader.requests).toHaveLength(2);
  });
});

describe('AWS CloudFront through Amazon Data Firehose (#2166)', () => {
  const firehose = (lines) => ({
    requestId: 'r1',
    timestamp: 1794990120000,
    records: lines.map((line) => ({ data: Buffer.from(`${line}\n`).toString('base64') })),
  });

  it("reads Firehose's envelope of standard log v2 JSON lines: decodes the user agent, joins host, path and query", async () => {
    const parsed = await readCloudFrontBody(fixture('cloudfront-firehose.json'));
    expect(parsed).toEqual({
      records: 4,
      requests: [
        {
          userAgent:
            'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
          ip: '20.171.206.9',
          url: 'https://www.acme.example/pricing/plans?ref=nav',
          status: 200,
          at: '2026-11-18T08:20:00.123Z',
          country: 'US',
        },
        {
          userAgent: expect.stringContaining('ClaudeBot/1.0'),
          ip: '160.79.104.10',
          url: 'https://www.acme.example/blog/cold-brew',
          status: 304,
          at: '2026-11-18T08:21:01.250Z',
          country: undefined,
        },
        {
          userAgent: 'Mozilla/5.0 (Macintosh) Chrome/129',
          ip: '203.0.113.9',
          url: 'https://d111111abcdef8.cloudfront.net/about',
          status: 404,
          at: '2026-11-18T08:22:00.000Z',
          country: undefined,
        },
      ],
    });
  });

  it('reads the same lines as the fixture of the log format itself, gzipped through readSenderBody', async () => {
    const lines = fixture('cloudfront-v2.jsonl').trim().split('\n');
    const body = gzipSync(Buffer.from(JSON.stringify(firehose(lines))));
    const parsed = await readSenderBody('cloudfront_firehose', body);
    expect(parsed.records).toBe(4);
    expect(parsed.requests.map((r) => r.ip)).toEqual([
      '20.171.206.9',
      '160.79.104.10',
      '203.0.113.9',
    ]);
  });

  it("reads nothing from a body that isn't an envelope, or Firehose's demo data", async () => {
    expect(await readCloudFrontBody('not json')).toEqual({ records: 0, requests: [] });
    expect(await readCloudFrontBody('{"records":"x"}')).toEqual({ records: 0, requests: [] });
    const demo = await readCloudFrontBody(
      JSON.stringify(firehose(['{"ticker_symbol":"QXZ","sector":"HEALTHCARE","price":84.51}'])),
    );
    expect(demo).toEqual({ records: 1, requests: [] });
  });

  it('keeps a user agent with a malformed escape as sent', async () => {
    const line = JSON.stringify({
      'timestamp(ms)': '1794990000000',
      'c-ip': '1.1.1.1',
      'cs(User-Agent)': 'Bot%20100%',
      'cs-uri-stem': '/',
      'sc-status': '200',
    });
    const parsed = await readCloudFrontBody(JSON.stringify(firehose([line])));
    expect(parsed.requests[0].userAgent).toBe('Bot%20100%');
    expect(parsed.requests[0].url).toBe('/');
  });

  it('refuses a delivery past the line limit', async () => {
    const line = JSON.stringify({ 'timestamp(ms)': '1', 'cs(User-Agent)': 'x' });
    const chunk = Array.from({ length: MAX_LOG_LINES + 1 }, () => line).join('\n');
    await expect(readCloudFrontBody(JSON.stringify(firehose([chunk])))).rejects.toBeInstanceOf(
      LogTooLargeError,
    );
  });
});
