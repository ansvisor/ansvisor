import { gzipSync } from 'zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /bots/ingest (AT-010): a connection's secret, then its body read by
 * kind — a Worker's batch, a Vercel drain's entries, a Logpush file or a
 * Fastly log stream — each sender's file is written in one step (claim, raw count, events).
 */

const connectionForSecret = vi.fn();
const ingestBotRequests = vi.fn();
const ingestLogFile = vi.fn();
const logFileRead = vi.fn();
vi.mock('../lib/bot-ingest.js', () => ({
  connectionForSecret: (...a) => connectionForSecret(...a),
  ingestBotRequests: (...a) => ingestBotRequests(...a),
  ingestLogFile: (...a) => ingestLogFile(...a),
  logFileHash: () => 'hash-1',
  logFileRead: (...a) => logFileRead(...a),
}));
vi.mock('../lib/logger.js', () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
const isOrgActiveCached = vi.fn();
const isOrgActive = vi.fn();
vi.mock('../lib/active-subscriptions.js', () => ({
  isOrgActive: (...a) => isOrgActive(...a),
  isOrgActiveCached: (...a) => isOrgActiveCached(...a),
}));
vi.mock('../lib/plan-guard.js', () => ({
  PlanLimitError: class PlanLimitError extends Error {
    constructor(message, statusCode = 403) {
      super(message);
      this.statusCode = statusCode;
    }
  },
}));

const { default: router, senderSecret } = await import('./bot-ingest.js');
const { PlanLimitError } = await import('../lib/plan-guard.js');
const { botIngestKey } = await import('../middleware/rate-limiter.js');
const { clearVerifiedTokens } = await import('../middleware/verified-tokens.js');

let server;
let url;

beforeEach(async () => {
  clearVerifiedTokens();
  connectionForSecret.mockReset();
  // Every organization on a plan unless a test says otherwise.
  isOrgActiveCached.mockReset().mockResolvedValue(true);
  isOrgActive.mockReset().mockResolvedValue(true);
  ingestBotRequests
    .mockReset()
    .mockResolvedValue({ received: 0, verified: 0, stored: 0, skipped: {} });
  ingestLogFile.mockReset().mockResolvedValue({ received: 0, verified: 0, stored: 0, skipped: {} });
  logFileRead.mockReset().mockResolvedValue(false);
  const app = express();
  app.use(router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  url = `http://127.0.0.1:${server.address().port}/bots/ingest`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const post = (secret, body) =>
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });

describe('senderSecret (#2165)', () => {
  const basic = (value) => `Basic ${Buffer.from(value).toString('base64')}`;

  it('reads a bearer token, or the password of Basic authentication', () => {
    expect(senderSecret('Bearer abot_x')).toBe('abot_x');
    expect(senderSecret(basic('ansvisor:abot_x'))).toBe('abot_x');
    expect(senderSecret(basic('ansvisor:abot:with:colons'))).toBe('abot:with:colons');
  });

  it('reads nothing from a missing header or Basic authentication without a password', () => {
    expect(senderSecret(undefined)).toBe('');
    expect(senderSecret(basic('ansvisor'))).toBe('');
  });
});

describe('Fastly HTTPS logging domain challenge', () => {
  it('returns the wildcard Fastly service proof without exposing a connection secret', async () => {
    const res = await fetch(url.replace('/bots/ingest', '/.well-known/fastly/logging/challenge'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(await res.text()).toBe('*');
    expect(connectionForSecret).not.toHaveBeenCalled();
  });
});

describe('POST /bots/ingest', () => {
  it("ingests a Worker's batch for the connection its secret names", async () => {
    const connection = { id: 'c1', organizationId: 'o1', kind: 'cloudflare_worker' };
    connectionForSecret.mockResolvedValue(connection);
    ingestBotRequests.mockResolvedValue({ received: 1, verified: 1, stored: 1, skipped: {} });
    const res = await post('abot_x', {
      requests: [{ userAgent: 'GPTBot', ip: '1.2.3.4', url: '/' }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ stored: 1, records: 1 });
    expect(connectionForSecret).toHaveBeenCalledWith('abot_x');
    expect(ingestBotRequests).toHaveBeenCalledWith(connection, [
      { userAgent: 'GPTBot', ip: '1.2.3.4', url: '/' },
    ]);
    expect(ingestLogFile).not.toHaveBeenCalled();
    expect(logFileRead).not.toHaveBeenCalled();
  });

  it("finds an Akamai DataStream connection by the secret in Basic authentication's password", async () => {
    connectionForSecret.mockResolvedValue(null);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from('ansvisor:abot_akamai').toString('base64')}`,
      },
      body: '{}',
    });
    expect(res.status).toBe(401);
    expect(connectionForSecret).toHaveBeenCalledWith('abot_akamai');
  });

  describe('AWS CloudFront through Amazon Data Firehose (#2166)', () => {
    const firehosePost = (key, body, extra = {}) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Amz-Firehose-Access-Key': key,
          'X-Amz-Firehose-Request-Id': 'req-1',
          ...extra,
        },
        body,
      });
    const line = JSON.stringify({
      'timestamp(ms)': String(Date.now()),
      'c-ip': '20.171.206.9',
      'cs(User-Agent)': 'GPTBot/1.2',
      'x-host-header': 'acme.example',
      'cs-uri-stem': '/menu',
      'cs-uri-query': '-',
      'sc-status': '200',
    });
    const envelope = JSON.stringify({
      requestId: 'req-1',
      timestamp: Date.now(),
      records: [{ data: Buffer.from(`${line}\n`).toString('base64') }],
    });

    it('finds the connection by the access key, reads the gzipped delivery, and answers with its requestId', async () => {
      const connection = { id: 'c9', organizationId: 'o1', kind: 'cloudfront_firehose' };
      connectionForSecret.mockResolvedValue(connection);
      ingestLogFile.mockResolvedValue({ received: 1, verified: 1, stored: 1, skipped: {} });
      const res = await firehosePost('abot_cf', gzipSync(Buffer.from(envelope)), {
        'Content-Encoding': 'gzip',
      });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toMatch(/^application\/json/);
      const answer = await res.json();
      expect(answer).toMatchObject({ requestId: 'req-1', stored: 1, records: 1 });
      expect(typeof answer.timestamp).toBe('number');
      expect(connectionForSecret).toHaveBeenCalledWith('abot_cf');
      const [, , parsed] = ingestLogFile.mock.calls[0];
      expect(parsed.requests).toEqual([
        expect.objectContaining({ userAgent: 'GPTBot/1.2', url: 'https://acme.example/menu' }),
      ]);
    });

    it('answers a resent delivery, and an unknown key, with the requestId too', async () => {
      connectionForSecret.mockResolvedValue({
        id: 'c9',
        organizationId: 'o1',
        kind: 'cloudfront_firehose',
      });
      logFileRead.mockResolvedValue(true);
      const resent = await firehosePost('abot_cf', envelope);
      expect(await resent.json()).toMatchObject({ requestId: 'req-1', duplicate: true });

      connectionForSecret.mockResolvedValue(null);
      const unknown = await firehosePost('abot_nope', envelope);
      expect(unknown.status).toBe(401);
      expect(await unknown.json()).toMatchObject({
        requestId: 'req-1',
        errorMessage: 'unknown_connection',
      });
    });

    it("gives the access key its connection's bucket for the next deliveries", async () => {
      connectionForSecret.mockResolvedValue({
        id: 'c9',
        organizationId: 'o1',
        kind: 'cloudfront_firehose',
      });
      const req = { headers: { 'x-amz-firehose-access-key': 'abot_cf' }, ip: '3.3.3.3' };
      expect(botIngestKey(req)).toBe('ip:3.3.3.3');
      expect((await firehosePost('abot_cf', envelope)).status).toBe(200);
      expect(botIngestKey(req)).toBe('bot:c9');
    });

    it("leaves other senders' answers as they were", async () => {
      connectionForSecret.mockResolvedValue({ id: 'c1', kind: 'cloudflare_worker' });
      const answer = await (await post('abot_x', { requests: [] })).json();
      expect(answer).not.toHaveProperty('requestId');
    });
  });

  it("reads a Vercel drain's entries as one file, keyed by its body", async () => {
    const connection = { id: 'c2', organizationId: 'o1', kind: 'vercel_drain' };
    connectionForSecret.mockResolvedValue(connection);
    const entries = [
      {
        proxy: {
          clientIp: '1.2.3.4',
          userAgent: ['GPTBot'],
          host: 'acme.example',
          path: '/',
          statusCode: 200,
          timestamp: 1792400000000,
        },
      },
      { source: 'build', message: 'done' },
    ];
    const res = await post('abot_x', entries);
    expect(res.status).toBe(200);
    expect((await res.json()).records).toBe(2);
    const [conn, hash, parsed] = ingestLogFile.mock.calls[0];
    expect(conn).toBe(connection);
    expect(hash).toBe('hash-1');
    expect(parsed.records).toBe(2);
    expect(parsed.requests).toHaveLength(1);
    expect(ingestBotRequests).not.toHaveBeenCalled();

    // A capped or locked file is answered with 200, so the sender doesn't retry it.
    ingestLogFile.mockResolvedValue({ received: 2, verified: 0, stored: 0, rawCapped: true });
    const capped = await post('abot_x', entries);
    expect(capped.status).toBe(200);
    expect(await capped.json()).toMatchObject({ received: 2, stored: 0, rawCapped: true });
  });

  it("reads Fastly's JSON log entries as one file", async () => {
    const connection = { id: 'c4', organizationId: 'o1', kind: 'fastly_log_stream' };
    connectionForSecret.mockResolvedValue(connection);
    const entries = [
      {
        timestamp: '1792400000',
        client_ip: '20.171.206.9',
        host: 'acme.example',
        request_user_agent: 'Mozilla/5.0 (compatible; GPTBot/1.2)',
        url: '/pricing?from=fastly',
        response_status: 200,
        country: 'US',
      },
      {
        timestamp: '1792400001',
        client_ip: '203.0.113.9',
        host: 'acme.example',
        request_user_agent: 'Mozilla/5.0 Chrome/129',
        url: '/about',
        response_status: 404,
        country: 'GB',
      },
    ];
    const res = await post('abot_x', entries);
    expect(res.status).toBe(200);
    expect((await res.json()).records).toBe(2);
    const [conn, hash, parsed] = ingestLogFile.mock.calls[0];
    expect(conn).toBe(connection);
    expect(hash).toBe('hash-1');
    expect(parsed.records).toBe(2);
    expect(parsed.requests).toEqual([
      {
        userAgent: 'Mozilla/5.0 (compatible; GPTBot/1.2)',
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
    expect(ingestBotRequests).not.toHaveBeenCalled();
  });

  it("opens a Logpush job's gzipped file, and refuses an unreadable one", async () => {
    connectionForSecret.mockResolvedValue({
      id: 'c3',
      organizationId: 'o1',
      kind: 'cloudflare_logpush',
    });
    const ok = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer abot_x' },
      body: gzipSync('{"content":"tests"}'),
    });
    expect(ok.status).toBe(200);
    expect(ingestLogFile.mock.calls[0][2].records).toBe(1);

    const bad = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer abot_x' },
      body: Buffer.from([0x1f, 0x8b, 0x00, 0x01, 0x02]),
    });
    expect(bad.status).toBe(400);
  });

  it('reads a log file once: a resent one is answered without opening it', async () => {
    const connection = { id: 'c2', organizationId: 'o1', kind: 'vercel_drain' };
    connectionForSecret.mockResolvedValue(connection);
    const entries = [{ source: 'build', message: 'done' }];
    logFileRead.mockResolvedValue(true);
    const again = await post('abot_x', entries);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ duplicate: true, stored: 0 });
    expect(logFileRead).toHaveBeenCalledWith(connection, 'hash-1');
    expect(ingestLogFile).not.toHaveBeenCalled();
  });

  it('answers 500 when the write fails, leaving nothing for the retry to count twice', async () => {
    const connection = { id: 'c2', organizationId: 'o1', kind: 'vercel_drain' };
    connectionForSecret.mockResolvedValue(connection);
    ingestLogFile.mockRejectedValue(new Error('database down'));
    const entries = [
      {
        proxy: {
          clientIp: '1.2.3.4',
          userAgent: ['GPTBot'],
          host: 'acme.example',
          path: '/',
          statusCode: 200,
          timestamp: 1792400000000,
        },
      },
    ];
    expect((await post('abot_x', entries)).status).toBe(500);
    // The claim, count and events were one transaction: nothing to give back.
    expect(ingestLogFile).toHaveBeenCalledTimes(1);
  });

  it('answers 413 for a file past the line limit, without reading it', async () => {
    connectionForSecret.mockResolvedValue({
      id: 'c3',
      organizationId: 'o1',
      kind: 'cloudflare_logpush',
    });
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer abot_x' },
      body: gzipSync(Array.from({ length: 20_001 }, () => '{}').join('\n')),
    });
    expect(res.status).toBe(413);
    expect(ingestLogFile).not.toHaveBeenCalled();
  });

  it('refuses an unknown secret', async () => {
    connectionForSecret.mockResolvedValue(null);
    expect((await post('abot_bad', { requests: [] })).status).toBe(401);
    expect(ingestBotRequests).not.toHaveBeenCalled();
    expect(isOrgActiveCached).not.toHaveBeenCalled();
    // A made-up secret earns no bucket of its own.
    expect(botIngestKey({ headers: { authorization: 'Bearer abot_bad' }, ip: '1.1.1.1' })).toBe(
      'ip:1.1.1.1',
    );
  });

  /**
   * Once the plan has ended (2026-10-27): answered 200, so the customer's
   * edge neither breaks nor retries, with nothing read or stored.
   */
  it("stores nothing for an organization whose plan has ended, and doesn't read the file", async () => {
    isOrgActiveCached.mockResolvedValue(false);
    connectionForSecret.mockResolvedValue({
      id: 'c1',
      organizationId: 'o1',
      kind: 'cloudflare_worker',
    });
    const worker = await post('abot_x', {
      requests: [{ userAgent: 'GPTBot', ip: '1.2.3.4', url: '/' }],
    });
    expect(worker.status).toBe(200);
    expect(await worker.json()).toEqual({ received: 0, verified: 0, stored: 0, inactive: true });
    expect(isOrgActiveCached).toHaveBeenCalledWith('o1');
    expect(ingestBotRequests).not.toHaveBeenCalled();

    connectionForSecret.mockResolvedValue({
      id: 'c3',
      organizationId: 'o1',
      kind: 'cloudflare_logpush',
    });
    const file = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer abot_x' },
      body: gzipSync('{"content":"tests"}'),
    });
    expect(file.status).toBe(200);
    expect(await file.json()).toMatchObject({ stored: 0, inactive: true });
    expect(logFileRead).not.toHaveBeenCalled();
    expect(ingestLogFile).not.toHaveBeenCalled();
  });

  it('answers the same when the plan ended within the remembered minutes, asked afresh', async () => {
    connectionForSecret.mockResolvedValue({
      id: 'c1',
      organizationId: 'o1',
      kind: 'cloudflare_worker',
    });
    ingestBotRequests.mockRejectedValue(new PlanLimitError('choose a plan', 402));
    isOrgActive.mockResolvedValue(false);
    const res = await post('abot_x', { requests: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ stored: 0, inactive: true });
    expect(isOrgActive).toHaveBeenCalledWith('o1');
  });

  it('answers 500, so the sender retries, when a plan that is on is refused', async () => {
    connectionForSecret.mockResolvedValue({
      id: 'c1',
      organizationId: 'o1',
      kind: 'cloudflare_worker',
    });
    ingestBotRequests.mockRejectedValue(new PlanLimitError('choose a plan', 402));
    const res = await post('abot_x', { requests: [] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'ingest_failed' });
    expect(isOrgActive).toHaveBeenCalledWith('o1');

    // A fresh read that fails too.
    isOrgActive.mockRejectedValue(new Error('organizations read: timeout'));
    expect((await post('abot_x', { requests: [] })).status).toBe(500);
  });

  it('answers 500, so the sender retries, when it cannot tell whether the plan has ended', async () => {
    isOrgActiveCached.mockRejectedValue(new Error('organizations read: timeout'));
    connectionForSecret.mockResolvedValue({
      id: 'c1',
      organizationId: 'o1',
      kind: 'cloudflare_worker',
    });
    expect((await post('abot_x', { requests: [] })).status).toBe(500);
    expect(ingestBotRequests).not.toHaveBeenCalled();
  });

  it("checks the secret before reading the body: an unknown one gets 401, not the body's 413", async () => {
    connectionForSecret.mockResolvedValue(null);
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer abot_bad' },
      body: Buffer.alloc(21 * 1024 * 1024),
    });
    expect(res.status).toBe(401);
    expect(logFileRead).not.toHaveBeenCalled();
  });

  it("gives a matched secret its connection's bucket for the next requests", async () => {
    connectionForSecret.mockResolvedValue({ id: 'c1', kind: 'cloudflare_worker' });
    const req = { headers: { authorization: 'Bearer abot_x' }, ip: '1.1.1.1' };
    expect(botIngestKey(req)).toBe('ip:1.1.1.1');
    expect((await post('abot_x', { requests: [] })).status).toBe(200);
    expect(botIngestKey(req)).toBe('bot:c1');
  });

  it('answers 500 when the secret lookup fails, without reading the body', async () => {
    connectionForSecret.mockRejectedValue(new Error('database down'));
    expect((await post('abot_x', { requests: [] })).status).toBe(500);
    expect(ingestBotRequests).not.toHaveBeenCalled();
  });
});
