import { BlockList, isIP } from 'node:net';
import supabaseAdmin from '../config/supabase.js';
import { recordActivity } from '../lib/activity-log.js';
import logger from '../lib/logger.js';
import { carriesActingSecret } from './acting-user.js';

/**
 * The IP allowlist (00684, #3491) on the API server. The dashboard calls this
 * API from the browser with the person's session, so a workspace that limits
 * where it's opened from must be checked here too, not only by the web app
 * (web/src/lib/ip-allowlist/access.ts, which this mirrors).
 *
 * A signed-in request whose workspace has the list on and whose address isn't
 * in it is answered 403 { code: 'ip_not_allowed' }. The web's Chat acting for
 * a member (acting-user.js) comes from the web server, which already checked
 * the person, and goes through.
 *
 * The address: the TRUSTED_CLIENT_IP_HEADER header when set (as on the web;
 * for x-forwarded-for its last entry), else Express's req.ip, which with
 * `trust proxy` 1 is the address the one proxy in front of the server saw.
 * An address that can't be read is refused while the list is on, never guessed.
 *
 * Each instance keeps a workspace's list and a person's workspace for
 * CACHE_MS. A read that fails keeps the last list known; with none known the
 * request goes through and the failure is logged, as on the web.
 */

export const CACHE_MS = 30_000;
export const REFUSAL_LOG_EVERY_MS = 60 * 60_000;
export const IP_REFUSED_CODE = 'ip_not_allowed';

const lists = new Map();
const workspaces = new Map();
const loggedRefusals = new Map();

/** For tests: forget everything. */
export function resetIpAllowlistCache() {
  lists.clear();
  workspaces.clear();
  loggedRefusals.clear();
}

/** A normalised address (an IPv4-mapped IPv6 address as IPv4), or null. */
export function normaliseIp(raw) {
  if (typeof raw !== 'string') return null;
  let ip = raw.trim();
  if (ip.startsWith('[') && ip.includes(']')) ip = ip.slice(1, ip.indexOf(']'));
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  return isIP(ip) ? ip.toLowerCase() : null;
}

/** The address a request came from, or null. */
export function clientIp(req, env = process.env) {
  const configured = env.TRUSTED_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (configured) {
    const value = req.headers?.[configured];
    const text = Array.isArray(value) ? value.join(',') : value;
    if (typeof text !== 'string') return null;
    return normaliseIp(configured === 'x-forwarded-for' ? text.split(',').pop() : text);
  }
  return normaliseIp(req.ip);
}

/** Whether `ip` is in one of the CIDR ranges (203.0.113.0/24, 2001:db8::/32, 198.51.100.9/32). */
export function ipInRanges(ip, ranges) {
  if (!ip) return false;
  const family = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  const list = new BlockList();
  for (const cidr of ranges) {
    const [address, prefix] = String(cidr).split('/');
    const type = isIP(address) === 6 ? 'ipv6' : isIP(address) === 4 ? 'ipv4' : null;
    if (!type) continue;
    const bits = prefix === undefined ? (type === 'ipv6' ? 128 : 32) : Number(prefix);
    if (Number.isInteger(bits)) list.addSubnet(address, bits, type);
  }
  return list.check(ip, family);
}

async function cached(map, key, read, what) {
  const held = map.get(key);
  if (held && Date.now() - held.at < CACHE_MS) return held.value;
  try {
    const value = await read();
    map.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    logger.error({ err, key }, `[ip-allowlist] could not read ${what}`);
    return held ? held.value : null;
  }
}

/** The ranges in force for a workspace, or null when its list is off. */
export function activeIpAllowlist(organizationId) {
  return cached(
    lists,
    organizationId,
    async () => {
      const { data, error } = await supabaseAdmin
        .from('organizations')
        .select(
          'ip_allowlist_enabled, organization_ip_rules!organization_ip_rules_organization_id_fkey(cidr)',
        )
        .eq('id', organizationId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.ip_allowlist_enabled
        ? (data.organization_ip_rules ?? []).map((r) => r.cidr)
        : null;
    },
    'the list',
  );
}

function workspaceOf(userId) {
  return cached(
    workspaces,
    userId,
    async () => {
      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select('organization_id')
        .eq('id', userId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data?.organization_id ?? null;
    },
    'the workspace',
  );
}

async function logRefusal(organizationId, userId) {
  const key = `${organizationId}:${userId}`;
  const last = loggedRefusals.get(key);
  if (last !== undefined && Date.now() - last < REFUSAL_LOG_EVERY_MS) return;
  loggedRefusals.set(key, Date.now());
  await recordActivity({
    orgId: organizationId,
    actorId: userId,
    action: 'security.ip_refused',
    details: { via: 'dashboard' },
  });
}

/** Express middleware, after decodeToken: refuses a request from outside the workspace's list. */
export async function refuseOutsideIpAllowlist(req, res, next) {
  try {
    if (!req.user?.id || carriesActingSecret(req)) return next();
    const organizationId = await workspaceOf(req.user.id);
    if (!organizationId) return next();
    const ranges = await activeIpAllowlist(organizationId);
    if (!ranges) return next();
    const ip = clientIp(req);
    if (ipInRanges(ip, ranges)) return next();
    await logRefusal(organizationId, req.user.id);
    return res.status(403).json({
      message: "Your workspace doesn't allow access from this network",
      code: IP_REFUSED_CODE,
    });
  } catch (err) {
    // Every read above fails open on its own; this is a bug, not a database hiccup.
    logger.error({ err }, '[ip-allowlist] check failed');
    return next();
  }
}
