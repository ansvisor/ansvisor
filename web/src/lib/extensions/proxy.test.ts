// @vitest-environment node
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bodyHash,
  canonicalRequest,
  extensionServiceConfig,
  identityHeaders,
  readLimitedBody,
  requestNonce,
  signRequest,
  upstreamPath,
} from './proxy';

afterEach(() => vi.unstubAllEnvs());

describe('extensionServiceConfig', () => {
  it('is null unless an http(s) address and a long enough secret are set', () => {
    vi.stubEnv('EXTENSIONS_SERVICE_URL', '');
    vi.stubEnv('EXTENSIONS_SERVICE_SECRET', 'x'.repeat(32));
    expect(extensionServiceConfig()).toBeNull();
    vi.stubEnv('EXTENSIONS_SERVICE_URL', 'ftp://service.example');
    expect(extensionServiceConfig()).toBeNull();
    vi.stubEnv('EXTENSIONS_SERVICE_URL', 'https://service.example/');
    vi.stubEnv('EXTENSIONS_SERVICE_SECRET', 'short');
    expect(extensionServiceConfig()).toBeNull();
    vi.stubEnv('EXTENSIONS_SERVICE_SECRET', 'x'.repeat(32));
    expect(extensionServiceConfig()).toEqual({
      url: 'https://service.example',
      secret: 'x'.repeat(32),
    });
  });
});

describe('the signature', () => {
  it('is an HMAC-SHA256 over method, path, timestamp, nonce, body hash and identity', () => {
    const identity = identityHeaders({
      userId: 'u1',
      organizationId: 'o1',
      role: 'admin',
      plan: 'growth',
      brandIds: ['b2', 'b1'],
    });
    expect(identity).toContainEqual(['x-ansvisor-brand-ids', 'b1,b2']);
    const body = new TextEncoder().encode('{"a":1}');
    const canonical = canonicalRequest({
      method: 'post',
      pathWithQuery: '/ext/items?x=1',
      timestamp: '1700000000',
      nonce: '00112233445566778899aabbccddeeff',
      bodySha256: bodyHash(body),
      identity,
    });
    expect(canonical).toBe(
      [
        'POST',
        '/ext/items?x=1',
        '1700000000',
        '00112233445566778899aabbccddeeff',
        bodyHash(body),
        'x-ansvisor-user-id:u1',
        'x-ansvisor-org-id:o1',
        'x-ansvisor-role:admin',
        'x-ansvisor-plan:growth',
        'x-ansvisor-brand-ids:b1,b2',
      ].join('\n'),
    );
    const expected = createHmac('sha256', 's3cret').update(canonical).digest('hex');
    expect(signRequest('s3cret', canonical)).toBe(`v1=${expected}`);
    expect(signRequest('other', canonical)).not.toBe(`v1=${expected}`);
    expect(bodyHash(null)).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('requestNonce', () => {
  it('is 16 random bytes in hex, new for every request', () => {
    const a = requestNonce();
    const b = requestNonce();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(b).toMatch(/^[0-9a-f]{32}$/);
    expect(a).not.toBe(b);
  });
});

describe('upstreamPath', () => {
  it('encodes each segment and refuses ones that would leave the path', () => {
    expect(upstreamPath(['ext', 'a b', 'c'])).toBe('/ext/a%20b/c');
    expect(upstreamPath([])).toBeNull();
    expect(upstreamPath(['ext', '..'])).toBeNull();
    expect(upstreamPath(['ext', '.'])).toBeNull();
    expect(upstreamPath(['ext', 'a/b'])).toBeNull();
    expect(upstreamPath(['ext', 'a\\b'])).toBeNull();
    expect(upstreamPath(['ext', ''])).toBeNull();
  });
});

describe('readLimitedBody', () => {
  const stream = (...parts: string[]) =>
    new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of parts) c.enqueue(new TextEncoder().encode(p));
        c.close();
      },
    });

  it('reads a body within the limit', async () => {
    const body = await readLimitedBody(stream('ab', 'cd'), 4);
    expect(new TextDecoder().decode(body!)).toBe('abcd');
    expect(await readLimitedBody(null, 4)).toEqual(new Uint8Array());
  });

  it('stops at the limit', async () => {
    expect(await readLimitedBody(stream('ab', 'cde'), 4)).toBeNull();
  });
});
