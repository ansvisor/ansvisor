import { createHmac } from 'node:crypto';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';
import { currentVia } from './via';

/**
 * Where a person is when they make a change, for the activity log (00842,
 * #3891). Server only.
 *
 * Only for what someone does themselves in the app: a request their browser
 * made. An agent's run, a schedule, an AI app connected through MCP or
 * another server's call has no address here, since it would be that
 * machine's, not the person's. Which header is trusted is client-ip.ts's to
 * say; without one, the address is unknown and left out.
 */

/** Browsers send Sec-Fetch-Site with each request, and a server action its id. */
function fromBrowser(headers: Pick<Headers, 'get'>): boolean {
  return headers.get('sec-fetch-site') !== null || headers.get('next-action') !== null;
}

/** The address of the person whose browser sent these headers, or null. */
export function personAddress(
  headers: Pick<Headers, 'get'>,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  if (currentVia() === 'agent' || !fromBrowser(headers)) return null;
  return clientIpFromHeaders(headers, env);
}

/** The same for the request being answered; null outside one. Never throws. */
export async function currentAddress(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers');
    return personAddress(await headers());
  } catch {
    return null;
  }
}

/** Mirrors server/src/lib/client-address.js, which reads it. */
export const CLIENT_ADDRESS_HEADER = 'x-client-address';
const PURPOSE = 'activity-log-client-address:v1';

/**
 * Tells the API server the person's address, for what it logs: it sees only
 * this app's own. Signed with the key both sides hold, so nobody else can
 * name an address. Empty without an address or the key.
 */
export function signedAddress(
  address: string | null,
  {
    secret = process.env.SUPABASE_SERVICE_ROLE_KEY,
    now = Date.now(),
  }: { secret?: string; now?: number } = {},
): Record<string, string> {
  if (!address || !secret) return {};
  const at = Math.floor(now / 1000);
  const signature = createHmac('sha256', secret)
    .update(`${PURPOSE};${address};${at}`)
    .digest('hex');
  return { [CLIENT_ADDRESS_HEADER]: `${address};${at};${signature}` };
}

/** signedAddress for the request being answered, to send with a call to the API. */
export async function addressHeaders(): Promise<Record<string, string>> {
  return signedAddress(await currentAddress());
}
