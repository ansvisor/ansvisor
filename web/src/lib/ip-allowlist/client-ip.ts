import { formatIp, parseIp } from './cidr';

/**
 * The address a request came from, for the IP allowlist (#3491). A header a
 * client can write itself is never trusted, so which header counts depends on
 * what sits in front of the web app:
 *
 *   * TRUSTED_CLIENT_IP_HEADER set (self-host behind your own proxy): that
 *     header only, e.g. `cf-connecting-ip` behind Cloudflare or `x-real-ip`
 *     behind nginx. Set it only when the proxy overwrites the header and the
 *     app can't be reached around the proxy. For `x-forwarded-for`, the last
 *     entry: the one your proxy added (entries before it came from the client).
 *   * On Vercel (VERCEL=1, Ansvisor Cloud): `x-real-ip`, else the first entry
 *     of `x-forwarded-for`. Vercel's edge writes both from the connection and
 *     overwrites whatever the client sent, so they can't be spoofed.
 *   * Otherwise: unknown (null). The allowlist can't be turned on then, and a
 *     workspace that has it on refuses the request rather than guess.
 *
 * The answer is a normalised address (compressed IPv6, an IPv4-mapped IPv6
 * address as IPv4), or null when the header is missing or isn't an address.
 */
export function clientIpFromHeaders(
  headers: Pick<Headers, 'get'>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const configured = env.TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  let raw: string | null = null;
  if (configured) {
    const value = headers.get(configured);
    raw = configured === 'x-forwarded-for' ? (value?.split(',').pop() ?? null) : value;
  } else if (env.VERCEL === '1') {
    raw = headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0] ?? null;
  }
  const ip = parseIp(raw);
  return ip ? formatIp(ip) : null;
}
