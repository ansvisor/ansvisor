import { parseIp } from '@/lib/ip-allowlist/cidr';

/**
 * The demo MCP server's request limit (#3840), per visitor address, in this
 * instance's memory: the endpoint may not touch the database, where the
 * signed-in server counts. An app on several instances therefore allows a
 * visitor somewhat more; an answer costs a few milliseconds and nothing else.
 *
 * Claude and ChatGPT connect from their own servers, so the people using them
 * share those addresses: the limit is the signed-in server's 120 a minute, not
 * a tighter one.
 */
export const DEMO_LIMIT_PER_MINUTE = 120;
const WINDOW_MS = 60_000;
/** The most visitors kept at once, so a flood of addresses can't fill the memory. */
export const MAX_VISITORS = 5_000;

const visitors = new Map<string, { count: number; until: number }>();

/** An IPv4 address, or an IPv6 one's /64, which is one connection's. One bucket for the unknown. */
function visitorKey(ip: string | null): string {
  const parsed = parseIp(ip);
  if (!parsed) return 'unknown';
  return parsed.version === 4 ? `4:${parsed.value}` : `6:${parsed.value >> BigInt(64)}`;
}

/** Counts one request; the seconds to wait when it is over the limit, else 0. */
export function hitDemoLimit(ip: string | null, now = Date.now()): number {
  const key = visitorKey(ip);
  const seen = visitors.get(key);
  if (seen && seen.until > now) {
    seen.count += 1;
    return seen.count > DEMO_LIMIT_PER_MINUTE ? Math.ceil((seen.until - now) / 1000) : 0;
  }
  // Set anew at the end: the map stays in the order the windows end.
  visitors.delete(key);
  for (const [other, { until }] of visitors) {
    if (until > now && visitors.size < MAX_VISITORS) break;
    visitors.delete(other);
  }
  visitors.set(key, { count: 1, until: now + WINDOW_MS });
  return 0;
}
