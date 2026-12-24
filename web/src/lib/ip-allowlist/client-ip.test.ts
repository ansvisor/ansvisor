import { describe, expect, it } from 'vitest';
import { clientIpFromHeaders } from './client-ip';

const headers = (values: Record<string, string>) => new Headers(values);

describe('clientIpFromHeaders', () => {
  it('trusts no header by default, so a spoofed one is never read', () => {
    const h = headers({ 'x-forwarded-for': '203.0.113.24', 'x-real-ip': '203.0.113.24' });
    expect(clientIpFromHeaders(h, {})).toBeNull();
  });

  it('on Vercel, reads x-real-ip, which the edge writes', () => {
    const h = headers({ 'x-real-ip': '203.0.113.24', 'x-forwarded-for': '198.51.100.1' });
    expect(clientIpFromHeaders(h, { VERCEL: '1' })).toBe('203.0.113.24');
  });

  it('on Vercel without x-real-ip, reads the first x-forwarded-for entry', () => {
    const h = headers({ 'x-forwarded-for': '203.0.113.24, 10.0.0.1' });
    expect(clientIpFromHeaders(h, { VERCEL: '1' })).toBe('203.0.113.24');
  });

  it('on Vercel, ignores cf-connecting-ip (a client could send it)', () => {
    const h = headers({ 'cf-connecting-ip': '203.0.113.24' });
    expect(clientIpFromHeaders(h, { VERCEL: '1' })).toBeNull();
  });

  it('reads only the configured header when one is set', () => {
    const h = headers({ 'cf-connecting-ip': '203.0.113.24', 'x-real-ip': '198.51.100.1' });
    const env = { TRUSTED_CLIENT_IP_HEADER: 'CF-Connecting-IP', VERCEL: '1' };
    expect(clientIpFromHeaders(h, env)).toBe('203.0.113.24');
    expect(clientIpFromHeaders(headers({ 'x-real-ip': '198.51.100.1' }), env)).toBeNull();
  });

  it('for x-forwarded-for, takes the last entry: the one the proxy added', () => {
    const h = headers({ 'x-forwarded-for': '1.1.1.1, 203.0.113.24' });
    expect(clientIpFromHeaders(h, { TRUSTED_CLIENT_IP_HEADER: 'x-forwarded-for' })).toBe(
      '203.0.113.24',
    );
  });

  it('normalises IPv6 and IPv4-mapped addresses', () => {
    const env = { TRUSTED_CLIENT_IP_HEADER: 'x-real-ip' };
    expect(clientIpFromHeaders(headers({ 'x-real-ip': '2001:0DB8::0001' }), env)).toBe(
      '2001:db8::1',
    );
    expect(clientIpFromHeaders(headers({ 'x-real-ip': '::ffff:203.0.113.24' }), env)).toBe(
      '203.0.113.24',
    );
  });

  it('answers null for a value that is not an address', () => {
    const env = { VERCEL: '1' };
    expect(clientIpFromHeaders(headers({ 'x-real-ip': 'unknown' }), env)).toBeNull();
    expect(clientIpFromHeaders(headers({}), env)).toBeNull();
  });
});
