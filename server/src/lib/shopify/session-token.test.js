import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { bearerToken, shopFromSessionToken } from './session-token.js';

/**
 * Shopify's session token (#3812): an admin extension's fetch names its shop
 * only through it. A wrong signature, another app's token, an expired one or
 * a dest that isn't a shop names none.
 */

const CONFIG = { apiKey: 'client-id', apiSecret: 'hush' };
const NOW = Date.parse('2026-12-25T12:00:00Z');
const T = NOW / 1000;

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

function sign(claims, { secret = CONFIG.apiSecret, alg = 'HS256' } = {}) {
  const head = b64({ alg, typ: 'JWT' });
  const body = b64(claims);
  const signature = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${signature}`;
}

const claims = (over = {}) => ({
  iss: 'https://acme-outdoor.myshopify.com/admin',
  dest: 'https://acme-outdoor.myshopify.com',
  aud: CONFIG.apiKey,
  sub: '42',
  exp: T + 60,
  nbf: T - 5,
  iat: T - 5,
  ...over,
});

describe('shopFromSessionToken', () => {
  it('names the shop of a valid token', () => {
    expect(shopFromSessionToken(sign(claims()), CONFIG, NOW)).toBe('acme-outdoor.myshopify.com');
  });

  it('refuses a token signed with another secret', () => {
    expect(shopFromSessionToken(sign(claims(), { secret: 'other' }), CONFIG, NOW)).toBeNull();
  });

  it('refuses another algorithm, even signed alike', () => {
    expect(shopFromSessionToken(sign(claims(), { alg: 'none' }), CONFIG, NOW)).toBeNull();
  });

  it('refuses another app’s token', () => {
    expect(shopFromSessionToken(sign(claims({ aud: 'other-app' })), CONFIG, NOW)).toBeNull();
  });

  it('refuses an expired token, and one not valid yet', () => {
    expect(shopFromSessionToken(sign(claims({ exp: T - 30 })), CONFIG, NOW)).toBeNull();
    expect(shopFromSessionToken(sign(claims({ nbf: T + 60 })), CONFIG, NOW)).toBeNull();
  });

  it('refuses a dest that isn’t a myshopify.com shop', () => {
    expect(shopFromSessionToken(sign(claims({ dest: 'https://evil.example' })), CONFIG, NOW)).toBe(
      null,
    );
    expect(
      shopFromSessionToken(
        sign(claims({ dest: 'http://acme-outdoor.myshopify.com' })),
        CONFIG,
        NOW,
      ),
    ).toBeNull();
  });

  it('refuses what isn’t a token', () => {
    for (const token of [null, '', 'a.b', 'a.b.c', 'x'.repeat(5000)]) {
      expect(shopFromSessionToken(token, CONFIG, NOW)).toBeNull();
    }
  });
});

describe('bearerToken', () => {
  it('reads an Authorization header', () => {
    expect(bearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(bearerToken('bearer  abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });
});
