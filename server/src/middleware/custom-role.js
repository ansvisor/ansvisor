import supabaseAdmin from '../config/supabase.js';
import { BILLING_ROUTES, COST_STOPPING, DATA_REMOVAL, DEMO_ROUTES } from './subscription.js';

/**
 * Custom roles (00670, #3649): what a person who holds one may write
 * through this API.
 *
 * A custom role is built on Manager or Analyst and holds only some of what
 * its base may do. The routes that are for admins and managers already ask
 * for their permission with the role (assertRole, lib/access.js); this asks,
 * once a request, that every other write is one the custom role does some
 * work in: a write under a path needs at least one of the path's
 * permissions, and a path not named here needs `daily`, so a new route is
 * never let through by its name alone.
 *
 * Nothing is asked of anyone without a custom role, and the answer never
 * widens a role: the routes' own checks still run after this. Open whatever
 * the role, as for a read-only workspace (middleware/subscription.js):
 * stopping a cost or an access, deleting what the person gave us, billing,
 * the demo brand, and refreshing a page's publishing status.
 *
 * Reads (GET, HEAD, OPTIONS) are never refused here: `view` is every role's.
 */

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Writes open whatever the custom role holds. */
export const OPEN_WRITES = [
  ...BILLING_ROUTES,
  ...COST_STOPPING,
  ...DATA_REMOVAL,
  ...DEMO_ROUTES,
  // Asking a CMS whether a page went live: nothing written but the status it reports.
  {
    method: 'POST',
    path: /^\/content-drafts\/(?:webflow|wordpress|framer|wix|hubspot|ghost|contentful|strapi|directus|payload-cms|sanity)-status\/?$/,
  },
  // Checking the brand's tracking snippet: nothing kept.
  { method: 'POST', path: /^\/brands\/[^/]+\/tracking-snippet\/check\/?$/ },
];

/**
 * The permissions a write needs, the first rule that matches its path (any
 * method unless one is named): one of them is enough.
 */
export const WRITE_RULES = [
  // Publishing and sending out.
  { method: 'POST', path: /^\/content-drafts\/(?:send|publish-cms)\/?$/, any: ['publish'] },
  { method: 'POST', path: /^\/content-drafts\/[^/]+\/(?:publish|take-down)\/?$/, any: ['publish'] },
  { method: 'POST', path: /^\/content\/webhook-test\/?$/, any: ['publish'] },
  { path: /^\/(?:cms|slack|hubspot|chat-outbound)(?:\/|$)/, any: ['publish'] },
  // A brief and the shopping path are AI's; the rest of the Content Editor is daily work.
  { method: 'POST', path: /^\/content-drafts\/[^/]+\/(?:brief|shopping-path)\/?$/, any: ['ai'] },
  { path: /^\/content-drafts(?:\/|$)/, any: ['daily'] },
  { path: /^\/content-pages(?:\/|$)/, any: ['daily'] },
  { method: 'POST', path: /^\/content\/[^/]+\/action\/?$/, any: ['daily'] },
  // FAQs for many pages: suggested and written by AI, sent to the site as drafts.
  { method: 'POST', path: /^\/content-faqs\/sets\/send\/?$/, any: ['publish'] },
  { path: /^\/content-faqs(?:\/|$)/, any: ['drafts', 'ai'] },
  { path: /^\/content(?:\/|$)/, any: ['drafts', 'ai', 'publish'] },
  // Tracking.
  { path: /^\/tracking(?:\/|$)/, any: ['tracking'] },
  // Prompts, topics, competitors and the catalog behind them.
  { method: 'POST', path: /^\/prompts\/fanout-intents\/?$/, any: ['ai'] },
  { method: 'POST', path: /^\/prompts\/[^/]+\/improve\/action\/?$/, any: ['daily'] },
  { path: /^\/prompts(?:\/|$)/, any: ['prompts', 'ai', 'daily'] },
  { method: 'POST', path: /^\/topics\/[^/]+\/(?:gap|opportunity)-action\/?$/, any: ['daily'] },
  { path: /^\/topics(?:\/|$)/, any: ['prompts', 'ai'] },
  { path: /^\/(?:competitors|volumes|catalog)(?:\/|$)/, any: ['prompts', 'ai'] },
  { method: 'POST', path: /^\/brands\/[^/]+\/detect-site-type\/?$/, any: ['prompts', 'ai'] },
  // Action Center, Site Audit and the brand's facts and numbers.
  { path: /^\/action-center(?:\/|$)/, any: ['daily', 'ai', 'publish'] },
  { path: /^\/(?:audits|mentions|business-hub|ai-text)(?:\/|$)/, any: ['daily'] },
  { path: /^\/brand-facts(?:\/|$)/, any: ['ai', 'daily'] },
  { path: /^\/reports(?:\/|$)/, any: ['ai', 'daily'] },
  { path: /^\/ads(?:\/|$)/, any: ['daily', 'drafts', 'prompts'] },
];

/** Every other write. */
export const DEFAULT_RULE = { any: ['daily'] };

const matches = (rule, method, path) =>
  (!rule.method || rule.method === method) && rule.path.test(path);

/** The permissions a write to `path` needs (one of them), or null when it is open. */
export function permissionsForWrite(method, path) {
  if (READ_METHODS.has(method)) return null;
  if (OPEN_WRITES.some((rule) => matches(rule, method, path))) return null;
  return (WRITE_RULES.find((rule) => matches(rule, method, path)) ?? DEFAULT_RULE).any;
}

/** The answer to a write the person's custom role doesn't allow. */
export const CUSTOM_ROLE_REFUSAL = {
  success: false,
  error: 'Your role does not allow this.',
  message: 'Your role does not allow this.',
  code: 'forbidden',
};

/**
 * Express middleware, after decodeToken: refuses (403 `forbidden`) a write
 * the signed-in person's custom role holds none of the permissions for.
 * A read of the profile or the permission that fails answers 503: the
 * request never goes on with more than the person may do.
 */
export async function refuseCustomRoleWrites(req, res, next) {
  const needed = permissionsForWrite(req.method, req.path);
  if (!needed || !req.user?.id) return next();
  try {
    const { data: profile, error } = await supabaseAdmin
      .from('profiles')
      .select('custom_role_id')
      .eq('id', req.user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!profile?.custom_role_id) return next();
    for (const permission of needed) {
      const { data, error: ruleError } = await supabaseAdmin.rpc('has_permission', {
        p_permission: permission,
        p_user_id: req.user.id,
      });
      if (ruleError) throw new Error(ruleError.message);
      if (data === true) return next();
    }
    return res.status(403).json(CUSTOM_ROLE_REFUSAL);
  } catch (err) {
    req.log?.error?.({ err }, 'custom role check failed');
    return res
      .status(503)
      .json({ success: false, error: 'Could not read access, try again', code: 'unavailable' });
  }
}
