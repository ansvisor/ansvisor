import { describe, expect, it } from 'vitest';
import { AI_BOTS } from './ai-bots.js';
import {
  AKAMAI_DATASTREAM_FIELDS,
  CLOUDFRONT_LOG_FIELDS,
  FASTLY_LOG_FORMAT,
  LOGPUSH_FIELDS,
  akamaiDataStream,
  cloudFrontFirehose,
  logpushJob,
  vercelDrain,
} from './bot-sender-setup.js';
import { readCloudFrontBody, readFastlyBody, readLogpushBody } from './bot-log-formats.js';

/** What a person copies into Cloudflare or Vercel (AT-010, spec §6.1 options B and C). */

const sender = { endpoint: 'https://api.example/bots/ingest', secret: 'abot_s3cret' };

describe('logpushJob', () => {
  it('filters the http_requests dataset to the bot list and sends the secret as a header', () => {
    const job = logpushJob(sender);
    expect(job.dataset).toBe('http_requests');
    expect(job.destination_conf).toBe(
      'https://api.example/bots/ingest?header_Authorization=Bearer%20abot_s3cret',
    );
    const filter = JSON.parse(job.filter);
    expect(filter.where.or.map((c) => c.value)).toEqual(AI_BOTS.map((b) => b.userAgent));
    expect(
      filter.where.or.every((c) => c.key === 'ClientRequestUserAgent' && c.operator === 'contains'),
    ).toBe(true);
    // Files stay within what the endpoint reads (bot-log-formats.js).
    expect(job.max_upload_records).toBe(10_000);
    expect(job.max_upload_bytes).toBe(5_000_000);
  });

  it('asks for the fields the server reads', async () => {
    const line = Object.fromEntries(
      LOGPUSH_FIELDS.map((f) => [f, f === 'EdgeResponseStatus' ? 200 : 'x']),
    );
    line.EdgeStartTimestamp = '2026-10-19T09:00:00Z';
    line.ClientIP = '1.2.3.4';
    expect((await readLogpushBody(JSON.stringify(line))).requests[0]).toMatchObject({
      ip: '1.2.3.4',
      status: 200,
      at: '2026-10-19T09:00:00.000Z',
    });
  });
});

describe('vercelDrain', () => {
  it('sends JSON logs with the secret as a custom header', () => {
    expect(vercelDrain(sender)).toEqual({
      endpoint: 'https://api.example/bots/ingest',
      format: 'json',
      headers: ['Authorization: Bearer abot_s3cret'],
      sources: ['static', 'lambda', 'edge', 'external', 'redirect'],
    });
  });
});

describe('Fastly HTTPS log format', () => {
  it('uses Fastly request variables and the fields read by its parser', async () => {
    expect(FASTLY_LOG_FORMAT).toContain('"timestamp": "%{time.start.sec}V"');
    expect(FASTLY_LOG_FORMAT).toContain('"client_ip": "%{req.http.Fastly-Client-IP}V"');
    expect(FASTLY_LOG_FORMAT).toContain('req.http.Fastly-Orig-Host');
    expect(FASTLY_LOG_FORMAT).toContain(
      '"request_user_agent": "%{json.escape(req.http.User-Agent)}V"',
    );
    expect(FASTLY_LOG_FORMAT).toContain('"url": "%{json.escape(req.url)}V"');
    expect(FASTLY_LOG_FORMAT).toContain('"response_status": %{resp.status}V');
    expect(FASTLY_LOG_FORMAT).toContain('"country": "%{client.geo.country_code}V"');
    const parsed = await readFastlyBody(
      JSON.stringify({
        timestamp: '1792400000',
        client_ip: '20.171.206.9',
        request_user_agent: 'Mozilla/5.0 (compatible; GPTBot/1.2)',
        url: '/pricing',
        response_status: 200,
        country: 'US',
      }),
    );
    expect(parsed.requests).toHaveLength(1);
  });
});

describe('akamaiDataStream (#2165)', () => {
  it('sends the secret as the Basic authentication password, with the fields the reader uses', () => {
    expect(akamaiDataStream(sender)).toEqual({
      endpoint: 'https://api.example/bots/ingest',
      format: 'json',
      authentication: 'basic',
      username: 'ansvisor',
      password: 'abot_s3cret',
      fields: AKAMAI_DATASTREAM_FIELDS,
    });
    expect(AKAMAI_DATASTREAM_FIELDS).toEqual(
      expect.arrayContaining(['reqTimeSec', 'cliIP', 'UA', 'reqHost', 'reqPath', 'statusCode']),
    );
  });
});

describe('cloudFrontFirehose (#2166)', () => {
  it('sends the secret as the Firehose access key, from a us-east-1 stream, with the fields the reader uses', () => {
    expect(cloudFrontFirehose(sender)).toEqual({
      endpoint: 'https://api.example/bots/ingest',
      accessKey: 'abot_s3cret',
      region: 'us-east-1',
      contentEncoding: 'GZIP',
      bufferSizeMiB: 1,
      bufferIntervalSeconds: 60,
      outputFormat: 'JSON',
      fields: CLOUDFRONT_LOG_FIELDS,
    });
  });

  it('lists every field the reader reads, by its CloudFront JSON name', async () => {
    const line = Object.fromEntries(CLOUDFRONT_LOG_FIELDS.map((field) => [field, '-']));
    Object.assign(line, {
      'timestamp(ms)': '1794990000000',
      'c-ip': '20.171.206.9',
      'cs(User-Agent)': 'GPTBot/1.2',
      'x-host-header': 'acme.example',
      'cs-uri-stem': '/menu',
      'cs-uri-query': 'x=1',
      'sc-status': '200',
      'c-country': 'US',
    });
    const body = { records: [{ data: Buffer.from(JSON.stringify(line)).toString('base64') }] };
    const parsed = await readCloudFrontBody(JSON.stringify(body));
    expect(parsed.requests).toEqual([
      {
        userAgent: 'GPTBot/1.2',
        ip: '20.171.206.9',
        url: 'https://acme.example/menu?x=1',
        status: 200,
        at: '2026-11-18T08:20:00.000Z',
        country: 'US',
      },
    ]);
  });
});
