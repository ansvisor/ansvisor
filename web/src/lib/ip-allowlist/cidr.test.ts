import { describe, expect, it } from 'vitest';
import {
  formatCidr,
  formatIp,
  ipAllowed,
  ipInRange,
  isSingleAddress,
  matchingRange,
  parseCidr,
  parseIp,
} from './cidr';

const ip = (text: string) => {
  const parsed = parseIp(text);
  if (!parsed) throw new Error(`not an address: ${text}`);
  return parsed;
};
const range = (text: string) => {
  const parsed = parseCidr(text);
  if (!parsed) throw new Error(`not a range: ${text}`);
  return parsed;
};
const norm = (text: string) => formatCidr(range(text));

describe('parseIp', () => {
  it('reads IPv4', () => {
    expect(formatIp(ip('203.0.113.7'))).toBe('203.0.113.7');
    expect(formatIp(ip('0.0.0.0'))).toBe('0.0.0.0');
    expect(formatIp(ip('255.255.255.255'))).toBe('255.255.255.255');
    expect(ip(' 10.1.2.3 ').version).toBe(4);
  });

  it('refuses what is not IPv4', () => {
    for (const bad of ['256.0.0.1', '1.2.3', '1.2.3.4.5', '010.0.0.1', '1.2.3.-4', 'a.b.c.d', '']) {
      expect(parseIp(bad), bad).toBeNull();
    }
    expect(parseIp(null)).toBeNull();
    expect(parseIp(undefined)).toBeNull();
  });

  it('reads IPv6, full and compressed, and writes it compressed', () => {
    expect(formatIp(ip('2001:0db8:0000:0000:0000:0000:0000:0001'))).toBe('2001:db8::1');
    expect(formatIp(ip('2001:DB8::1'))).toBe('2001:db8::1');
    expect(formatIp(ip('::'))).toBe('::');
    expect(formatIp(ip('::1'))).toBe('::1');
    expect(formatIp(ip('fe80::'))).toBe('fe80::');
    // The longest zero run is compressed; one zero group is not.
    expect(formatIp(ip('2001:db8:0:1:0:0:0:1'))).toBe('2001:db8:0:1::1');
    expect(formatIp(ip('2001:db8:1:1:1:1:0:1'))).toBe('2001:db8:1:1:1:1:0:1');
    // On a tie, the first run.
    expect(formatIp(ip('2001:0:0:1:0:0:1:1'))).toBe('2001::1:0:0:1:1');
  });

  it('drops brackets and zones', () => {
    expect(formatIp(ip('[2001:db8::1]'))).toBe('2001:db8::1');
    expect(formatIp(ip('fe80::1%eth0'))).toBe('fe80::1');
  });

  it('reads an IPv4-mapped IPv6 address as IPv4', () => {
    const mapped = ip('::ffff:203.0.113.7');
    expect(mapped.version).toBe(4);
    expect(formatIp(mapped)).toBe('203.0.113.7');
    expect(formatIp(ip('::ffff:cb00:7107'))).toBe('203.0.113.7');
  });

  it('refuses what is not IPv6', () => {
    for (const bad of [
      '2001:db8::1::1',
      '2001:db8:1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7',
      '1:2:3:4:5:6:7:8::',
      '2001:db8::g',
      '12345::1',
      '1.2.3.4::',
      '::1.2.3.4:5',
      ':1',
    ]) {
      expect(parseIp(bad), bad).toBeNull();
    }
  });
});

describe('parseCidr', () => {
  it('takes an address alone as one address', () => {
    expect(range('203.0.113.7').prefix).toBe(32);
    expect(range('2001:db8::1').prefix).toBe(128);
    expect(isSingleAddress(range('203.0.113.7'))).toBe(true);
    expect(isSingleAddress(range('203.0.113.0/24'))).toBe(false);
  });

  it('clears host bits', () => {
    expect(norm('10.0.0.5/24')).toBe('10.0.0.0/24');
    expect(norm('2001:db8:4a1c::17/48')).toBe('2001:db8:4a1c::/48');
    expect(norm('203.0.113.7/32')).toBe('203.0.113.7');
    expect(norm('2001:db8::1/128')).toBe('2001:db8::1');
  });

  it('reads the edge masks', () => {
    expect(norm('1.2.3.4/0')).toBe('0.0.0.0/0');
    expect(norm('128.1.2.3/1')).toBe('128.0.0.0/1');
    expect(norm('1.2.3.4/31')).toBe('1.2.3.4/31');
    expect(norm('1.2.3.5/31')).toBe('1.2.3.4/31');
    expect(norm('ffff::1/1')).toBe('8000::/1');
    expect(norm('2001:db8::/127')).toBe('2001:db8::/127');
    expect(norm('::/0')).toBe('::/0');
  });

  it('turns an IPv4-mapped range into the IPv4 range', () => {
    expect(norm('::ffff:203.0.113.0/120')).toBe('203.0.113.0/24');
    expect(parseCidr('::ffff:203.0.113.0/90')).toBeNull();
  });

  it('refuses a prefix out of bounds or malformed', () => {
    for (const bad of [
      '1.2.3.4/33',
      '2001:db8::/129',
      '1.2.3.4/',
      '1.2.3.4/-1',
      '1.2.3.4/08',
      '1.2.3.4/a',
      '/24',
      '1.2.3.4/24/1',
    ]) {
      expect(parseCidr(bad), bad).toBeNull();
    }
  });
});

describe('matching', () => {
  it('matches IPv4 inside and at the edges of a range', () => {
    const office = range('203.0.113.0/24');
    expect(ipInRange(ip('203.0.113.0'), office)).toBe(true);
    expect(ipInRange(ip('203.0.113.255'), office)).toBe(true);
    expect(ipInRange(ip('203.0.112.255'), office)).toBe(false);
    expect(ipInRange(ip('203.0.114.0'), office)).toBe(false);
  });

  it('matches a single address exactly', () => {
    expect(ipInRange(ip('198.51.100.7'), range('198.51.100.7'))).toBe(true);
    expect(ipInRange(ip('198.51.100.8'), range('198.51.100.7'))).toBe(false);
  });

  it('matches /0 and /1', () => {
    expect(ipInRange(ip('8.8.8.8'), range('0.0.0.0/0'))).toBe(true);
    expect(ipInRange(ip('127.0.0.1'), range('0.0.0.0/1'))).toBe(true);
    expect(ipInRange(ip('128.0.0.1'), range('0.0.0.0/1'))).toBe(false);
    expect(ipInRange(ip('2001:db8::1'), range('::/0'))).toBe(true);
  });

  it('matches IPv6', () => {
    const office = range('2001:db8:4a1c::/48');
    expect(ipInRange(ip('2001:db8:4a1c::17'), office)).toBe(true);
    expect(ipInRange(ip('2001:db8:4a1c:ffff:ffff:ffff:ffff:ffff'), office)).toBe(true);
    expect(ipInRange(ip('2001:db8:4a1d::'), office)).toBe(false);
    expect(ipInRange(ip('2001:db8::1'), range('2001:db8::/127'))).toBe(true);
    expect(ipInRange(ip('2001:db8::2'), range('2001:db8::/127'))).toBe(false);
  });

  it('never matches across versions', () => {
    expect(ipInRange(ip('2001:db8::1'), range('0.0.0.0/0'))).toBe(false);
    expect(ipInRange(ip('1.2.3.4'), range('::/0'))).toBe(false);
  });

  it('matches an IPv4-mapped client against IPv4 ranges', () => {
    expect(ipAllowed('::ffff:203.0.113.24', ['203.0.113.0/24'])).toBe(true);
  });

  it('reads the ranges as Postgres writes cidr', () => {
    const rules = ['198.51.100.7/32', '203.0.113.0/24', '2001:db8:4a1c::/48'];
    expect(matchingRange('203.0.113.24', rules)).toBe('203.0.113.0/24');
    expect(matchingRange('198.51.100.7', rules)).toBe('198.51.100.7/32');
    expect(matchingRange('2001:db8:4a1c::17', rules)).toBe('2001:db8:4a1c::/48');
    expect(matchingRange('88.230.14.9', rules)).toBeNull();
  });

  it('allows nothing for no ranges, a bad range or a bad address', () => {
    expect(ipAllowed('203.0.113.24', [])).toBe(false);
    expect(ipAllowed('203.0.113.24', ['not a range'])).toBe(false);
    expect(ipAllowed(null, ['0.0.0.0/1'])).toBe(false);
    expect(ipAllowed('unknown', ['0.0.0.0/1'])).toBe(false);
  });
});
