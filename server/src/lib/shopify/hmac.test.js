import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { signedMessage, verifyQueryHmac, verifyWebhookHmac } from './hmac.js';

/**
 * Shopify's signatures (#1266): a signed link (install, OAuth callback) and a
 * webhook's raw body. A wrong, missing, old or other shop's signature fails.
 */

const SECRET = 'hush';
const NOW = Date.parse('2026-12-24T12:00:00Z');
const T = String(NOW / 1000);

function signQuery(query, secret = SECRET) {
  return {
    ...query,
    hmac: createHmac('sha256', secret).update(signedMessage(query)).digest('hex'),
  };
}

describe('signedMessage', () => {
  it('sorts the parameters and leaves out hmac and signature', () => {
    expect(
      signedMessage({
        shop: 's.myshopify.com',
        code: 'c',
        hmac: 'x',
        signature: 'y',
        timestamp: T,
      }),
    ).toBe(`code=c&shop=s.myshopify.com&timestamp=${T}`);
  });

  it('writes a repeated parameter as Shopify does', () => {
    expect(signedMessage({ 'ids[]': ['1', '2'] })).toBe('ids[]=["1", "2"]');
  });
});

describe('verifyQueryHmac', () => {
  const base = { shop: 'acme-outdoor.myshopify.com', code: 'abc', state: 'st', timestamp: T };

  it('takes a genuine, recent link', () => {
    expect(verifyQueryHmac(signQuery(base), SECRET, { now: NOW })).toBe(true);
  });

  it('refuses another secret, a changed parameter or a missing hmac', () => {
    expect(verifyQueryHmac(signQuery(base, 'other'), SECRET, { now: NOW })).toBe(false);
    expect(verifyQueryHmac({ ...signQuery(base), code: 'changed' }, SECRET, { now: NOW })).toBe(
      false,
    );
    expect(verifyQueryHmac(base, SECRET, { now: NOW })).toBe(false);
    expect(verifyQueryHmac({ ...base, hmac: 'zz' }, SECRET, { now: NOW })).toBe(false);
  });

  it('refuses an old link, one from the future, and a shop that isn’t one', () => {
    const old = signQuery({ ...base, timestamp: String(NOW / 1000 - 301) });
    expect(verifyQueryHmac(old, SECRET, { now: NOW })).toBe(false);
    const ahead = signQuery({ ...base, timestamp: String(NOW / 1000 + 120) });
    expect(verifyQueryHmac(ahead, SECRET, { now: NOW })).toBe(false);
    const evil = signQuery({ ...base, shop: 'evil.example.com' });
    expect(verifyQueryHmac(evil, SECRET, { now: NOW })).toBe(false);
  });
});

describe('verifyWebhookHmac', () => {
  const body = Buffer.from('{"id":1,"title":"Tent"}');
  const header = createHmac('sha256', SECRET).update(body).digest('base64');

  it('takes the body Shopify signed', () => {
    expect(verifyWebhookHmac(body, header, SECRET)).toBe(true);
  });

  it('refuses a changed body, another secret, or no header', () => {
    expect(verifyWebhookHmac(Buffer.from('{"id":2}'), header, SECRET)).toBe(false);
    expect(verifyWebhookHmac(body, header, 'other')).toBe(false);
    expect(verifyWebhookHmac(body, undefined, SECRET)).toBe(false);
    expect(verifyWebhookHmac(body, 'bm90IGl0', SECRET)).toBe(false);
    expect(verifyWebhookHmac('not a buffer', header, SECRET)).toBe(false);
  });
});
