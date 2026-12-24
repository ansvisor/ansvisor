/**
 * IPv4 and IPv6 addresses and CIDR ranges for the IP allowlist (#3491):
 * parsing, normalising and matching, with no dependency, so the proxy, the
 * API/MCP auth and the settings page share one rule.
 *
 * An IPv4-mapped IPv6 address (::ffff:203.0.113.7, which a dual-stack
 * socket reports for an IPv4 client) is read as the IPv4 address, so it
 * matches IPv4 ranges. An IPv6 zone (fe80::1%eth0) and brackets ([::1]) are
 * dropped. IPv4 parts are plain decimals: a leading zero (010.0.0.1), which
 * some parsers read as octal, is refused rather than guessed.
 */

export type IpVersion = 4 | 6;

export interface ParsedIp {
  version: IpVersion;
  /** The address as a number: 32 bits for IPv4, 128 for IPv6. */
  value: bigint;
}

export interface IpRange {
  version: IpVersion;
  /** The first address of the range (host bits cleared). */
  base: bigint;
  /** The prefix length: 0–32 for IPv4, 0–128 for IPv6. */
  prefix: number;
}

const BITS: Record<IpVersion, number> = { 4: 32, 6: 128 };

function parseIpv4(text: string): bigint | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;
  let value = BigInt(0);
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = (value << BigInt(8)) | BigInt(n);
  }
  return value;
}

function parseIpv6(text: string): bigint | null {
  if (!/^[0-9a-f:.]+$/i.test(text)) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;

  const groupsOf = (half: string): number[] | null => {
    if (half === '') return [];
    const out: number[] = [];
    const parts = half.split(':');
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      // An embedded IPv4 address, only as the last part (::ffff:1.2.3.4).
      if (part.includes('.')) {
        if (i !== parts.length - 1) return null;
        const v4 = parseIpv4(part);
        if (v4 === null) return null;
        out.push(Number(v4 >> BigInt(16)), Number(v4 & BigInt(0xffff)));
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
      out.push(parseInt(part, 16));
    }
    return out;
  };

  // An embedded IPv4 address ends the address: never before "::".
  if (halves.length === 2 && halves[0].includes('.')) return null;
  const head = groupsOf(halves[0]);
  const tail = halves.length === 2 ? groupsOf(halves[1]) : [];
  if (!head || !tail) return null;
  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    // "::" stands for at least one group of zeros.
    if (missing < 1) return null;
    groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  return groups.reduce((acc, g) => (acc << BigInt(16)) | BigInt(g), BigInt(0));
}

const MAPPED_PREFIX = BigInt('0xffff00000000');
const MAPPED_MASK = BigInt('0xffffffffffffffffffffffff00000000');

/** An address, or null when the text isn't one. */
export function parseIp(input: string | null | undefined): ParsedIp | null {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const zone = text.indexOf('%');
  if (zone !== -1) text = text.slice(0, zone);
  if (!text || text.length > 45) return null;

  if (!text.includes(':')) {
    const v4 = parseIpv4(text);
    return v4 === null ? null : { version: 4, value: v4 };
  }
  const v6 = parseIpv6(text);
  if (v6 === null) return null;
  // ::ffff:a.b.c.d is the IPv4 address a.b.c.d.
  if ((v6 & MAPPED_MASK) === MAPPED_PREFIX) {
    return { version: 4, value: v6 & BigInt(0xffffffff) };
  }
  return { version: 6, value: v6 };
}

/** An address written the usual way: dotted IPv4, compressed lower-case IPv6 (RFC 5952). */
export function formatIp(ip: ParsedIp): string {
  if (ip.version === 4) {
    const v = ip.value;
    return [24, 16, 8, 0].map((s) => Number((v >> BigInt(s)) & BigInt(255))).join('.');
  }
  const groups: number[] = [];
  for (let i = 7; i >= 0; i--) groups.push(Number((ip.value >> BigInt(i * 16)) & BigInt(0xffff)));
  // The longest run of two or more zero groups becomes "::" (the first one on a tie).
  let bestStart = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (groups[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && groups[j] === 0) j++;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = groups.map((g) => g.toString(16));
  if (bestStart === -1) return hex.join(':');
  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLen).join(':');
  return `${left}::${right}`;
}

function maskOf(version: IpVersion, prefix: number): bigint {
  const bits = BITS[version];
  if (prefix === 0) return BigInt(0);
  const all = (BigInt(1) << BigInt(bits)) - BigInt(1);
  return (all >> BigInt(bits - prefix)) << BigInt(bits - prefix);
}

/**
 * A range, or null when the text isn't one: an address alone (a /32 or a
 * /128) or address/prefix. Host bits are cleared, so 10.0.0.5/24 is
 * 10.0.0.0/24.
 */
export function parseCidr(input: string | null | undefined): IpRange | null {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  const slash = text.indexOf('/');
  const ip = parseIp(slash === -1 ? text : text.slice(0, slash));
  if (!ip) return null;
  let prefix = BITS[ip.version];
  if (slash !== -1) {
    const p = text.slice(slash + 1);
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    prefix = Number(p);
    // An IPv4-mapped address with an IPv6 prefix (::ffff:1.2.3.0/120): the
    // IPv4 prefix is what's left of the last 32 bits.
    const writtenAsV6 = text.slice(0, slash).includes(':');
    if (ip.version === 4 && writtenAsV6) {
      if (prefix < 96 || prefix > 128) return null;
      prefix -= 96;
    }
    if (prefix > BITS[ip.version]) return null;
  }
  return { version: ip.version, base: ip.value & maskOf(ip.version, prefix), prefix };
}

/** A range written the usual way: the address alone for a single address, else address/prefix. */
export function formatCidr(range: IpRange): string {
  const address = formatIp({ version: range.version, value: range.base });
  return range.prefix === BITS[range.version] ? address : `${address}/${range.prefix}`;
}

/** Whether a range holds one address only. */
export function isSingleAddress(range: IpRange): boolean {
  return range.prefix === BITS[range.version];
}

/** Whether the address is in the range. */
export function ipInRange(ip: ParsedIp, range: IpRange): boolean {
  if (ip.version !== range.version) return false;
  return (ip.value & maskOf(range.version, range.prefix)) === range.base;
}

/**
 * The first of the ranges (as text, e.g. from organization_ip_rules.cidr)
 * that holds the address, or null for none, an address that isn't one, or
 * no ranges.
 */
export function matchingRange(
  ipText: string | null | undefined,
  ranges: readonly string[],
): string | null {
  const ip = parseIp(ipText);
  if (!ip) return null;
  for (const text of ranges) {
    const range = parseCidr(text);
    if (range && ipInRange(ip, range)) return text;
  }
  return null;
}

/** Whether the address is in any of the ranges. */
export function ipAllowed(ipText: string | null | undefined, ranges: readonly string[]): boolean {
  return matchingRange(ipText, ranges) !== null;
}
