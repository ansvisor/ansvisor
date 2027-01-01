import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Where the person behind a request is, for the activity log (00842, #3891).
 *
 * The browser reaches this API through the web app (its /api/aeo proxy and
 * its server actions), so the connection's own address is the web app's. The
 * web says the person's in CLIENT_ADDRESS_HEADER, signed with the key both
 * sides hold (web/src/lib/activity-log/client-address.ts, which this
 * mirrors): `<address>;<unix seconds>;<HMAC-SHA256>`. One that isn't signed,
 * is changed or is old is read as no address, never guessed from another
 * header, since anyone can write those.
 *
 * The address is for the log alone: it opens nothing, and is never logged
 * elsewhere.
 */
export const CLIENT_ADDRESS_HEADER = 'x-client-address';

/** A signed address is taken this long after it was signed, either way. */
export const CLIENT_ADDRESS_MAX_AGE_S = 300;

const PURPOSE = 'activity-log-client-address:v1';

function signature(address, at, secret) {
  return createHmac('sha256', secret).update(`${PURPOSE};${address};${at}`).digest('hex');
}

/** The address a header names, or null when it isn't the web app's, or is old. */
export function readClientAddress(
  header,
  { secret = process.env.SUPABASE_SERVICE_ROLE_KEY, now = Date.now() } = {},
) {
  if (!secret || typeof header !== 'string' || header.length > 200) return null;
  const [address, at, sent, ...more] = header.split(';');
  if (more.length > 0 || !/^[0-9a-f.:]{2,45}$/.test(address)) return null;
  if (!/^\d{1,12}$/.test(at ?? '') || !/^[0-9a-f]{64}$/.test(sent ?? '')) return null;
  const expected = Buffer.from(signature(address, at, secret));
  if (!timingSafeEqual(expected, Buffer.from(sent))) return null;
  return Math.abs(now / 1000 - Number(at)) <= CLIENT_ADDRESS_MAX_AGE_S ? address : null;
}

const scope = new AsyncLocalStorage();

/** Express middleware, after decodeToken: what this person does here is done from this address. */
export function rememberClientAddress(req, res, next) {
  const address = readClientAddress(req.headers?.[CLIENT_ADDRESS_HEADER]);
  if (!address) return next();
  return scope.run({ address, userId: req.user?.id ?? null }, () => next());
}

/**
 * Where `userId` is, when theirs is the request running; null otherwise. Asked
 * for the person, since work a request starts can go on to do someone else's.
 */
export function clientAddressOf(userId) {
  const store = scope.getStore();
  return store && userId && store.userId === userId ? store.address : null;
}
