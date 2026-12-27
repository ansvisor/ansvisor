import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import {
  PROVIDERS,
  entityIdFor,
  isKnownProvider,
  isComposioConfigured,
  initiateConnection,
  getActiveConnection,
  listActiveConnections,
  deleteConnection,
  connectedAccountStatus,
  listGscSites,
  listGaProperties,
  isSlackConfigured,
} from '../lib/composio.js';
import {
  BRAND_GOOGLE_PROVIDERS,
  activateBrandAccount,
  brandConnection,
  composioTarget,
  removeBrandAccount,
  startBrandAccount,
  usableAccounts,
  useAccountForBrand,
} from '../lib/brand-integrations.js';
import { googleAdsLive } from '../config/ads.js';
import { adsEnabled } from '../lib/ads-flag.js';
import { runGscSync } from '../lib/gsc-sync.js';
import { runGaSync } from '../lib/ga-sync.js';
import { detectPageOpportunitiesInWindow } from '../lib/page-opportunities.js';
import { assertBrandAccess, assertAllBrands } from '../lib/access.js';
import { logIntegration } from '../lib/activity-log.js';
import { logExportSent } from '../lib/activity-usage.js';
import { assertSignInReach, reachableBrandIds } from '../lib/brand-integration-reach.js';

import { exportSheet, sheetExportBody } from '../lib/sheets-export.js';
import { docExportBody, exportDoc } from '../lib/docs-export.js';
import { exportNotionPage, notionExportBody } from '../lib/notion-export.js';

const router = Router();

const GSC = 'google-search-console';
const GA = 'google-analytics';
const GMC = 'google-merchant-center';
const GOOGLE_ADS = 'google-ads';
const WRITE_ROLES = ['admin', 'manager'];

const SHEETS = 'google-sheets';
const DOCS = 'google-docs';
const NOTION = 'notion';

/**
 * Google Sheets (#2172), Google Docs (#2173) and Notion (#2174) are a person's own sign-in,
 * never the workspace's: each lives under the person's own Composio entity,
 * with no integration_connections row, so Settings › Integrations shows each
 * person their own, exports write only to their Drive (or Notion workspace), and no one else (an
 * admin included) can use or remove it. The value is the entity's prefix.
 */
const PERSONAL = { [SHEETS]: 'sheets', [DOCS]: 'docs', [NOTION]: 'notion' };

const isPersonal = (provider) => Object.hasOwn(PERSONAL, provider);

function personalEntity(provider, organizationId, userId) {
  return `${PERSONAL[provider]}_${organizationId}_${userId}`;
}

async function getProfile(userId) {
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('organization_id, role')
    .eq('id', userId)
    .single();
  if (error) throw new Error(`Failed to load profile: ${error.message}`);
  if (!profile?.organization_id) {
    const err = new Error('No organization found for user.');
    err.status = 400;
    throw err;
  }
  return profile;
}

async function upsertConnectionRow(organizationId, provider, fields) {
  const { error } = await supabaseAdmin.from('integration_connections').upsert(
    {
      organization_id: organizationId,
      provider,
      updated_at: new Date().toISOString(),
      ...fields,
    },
    { onConflict: 'organization_id,provider' },
  );
  if (error) throw new Error(`Failed to save connection: ${error.message}`);
}

/**
 * The workspace's sign-in was just finished: in the activity log, once, by
 * whoever started it. The row leaves 'pending' for one caller only, so two
 * tabs asking for the status log it once. Never fails the status read.
 */
async function logFinishedSignIn(req, organizationId, provider) {
  try {
    const { data, error } = await supabaseAdmin
      .from('integration_connections')
      .update({ status: 'connected' })
      .eq('organization_id', organizationId)
      .eq('provider', provider)
      .eq('status', 'pending')
      .select('connected_by');
    if (error) throw new Error(error.message);
    if (!data?.length) return;
    await logIntegration({
      orgId: organizationId,
      actorId: data[0].connected_by,
      provider,
      change: 'connected',
    });
  } catch (err) {
    req.log.error({ err }, 'integration sign-in not logged');
  }
}

/** Postgres' code for a missing table, PostgREST's for one not in its cache (before 00470). */
const NOT_MIGRATED = new Set(['42P01', 'PGRST205']);

/**
 * The workspace's own live Composio account for `provider`: the one its
 * integration_connections row names. Brands' own logins share the
 * workspace's entity (BRAND-ACCESS PR 15), so the entity alone could answer
 * with a brand's. A row with no account id (never connected, or reset)
 * takes the entity's first active account that is no brand's own login.
 */
async function workspaceActiveConnection(organizationId, provider, entityId) {
  const { data: row, error } = await supabaseAdmin
    .from('integration_connections')
    .select('composio_account_id')
    .eq('organization_id', organizationId)
    .eq('provider', provider)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (row?.composio_account_id) {
    return getActiveConnection(provider, entityId, row.composio_account_id);
  }
  const { data: own, error: ownError } = await supabaseAdmin
    .from('integration_accounts')
    .select('composio_account_id')
    .eq('organization_id', organizationId)
    .eq('provider', provider)
    .is('integration_connection_id', null);
  if (ownError && !NOT_MIGRATED.has(ownError.code)) throw new Error(ownError.message);
  const brandLogins = new Set((own ?? []).map((a) => a.composio_account_id).filter(Boolean));
  const active = await listActiveConnections(provider, entityId);
  return active.find((item) => !brandLogins.has(item.id)) ?? null;
}

/**
 * Resolve `:provider` and reject anything unknown before it reaches Composio.
 * Keeps the URL space closed — only providers declared in PROVIDERS exist.
 */
function resolveProvider(req, res) {
  const { provider } = req.params;
  // Google Ads exists only with Ads (ADS_ENABLED), as every /api/ads path does,
  // and while Google Ads is live (config/ads.js: ChatGPT Ads only at launch).
  if (
    !isKnownProvider(provider) ||
    (provider === GOOGLE_ADS && !(adsEnabled() && googleAdsLive()))
  ) {
    res.status(404).json({ error: 'Unknown integration provider.' });
    return null;
  }
  return provider;
}

function notConfigured(res, provider) {
  return res
    .status(503)
    .json({ error: `${PROVIDERS[provider].label} integration is not configured.` });
}

/**
 * GET /api/integrations/config
 *
 * Which integrations this deployment has credentials for. Env only — no
 * Composio round trip — so a surface can decide what to offer without paying
 * ~450ms per provider to ask whether a flow even exists.
 *
 * Declared before the `:provider` routes below, which would otherwise claim
 * this path. DataForSEO is included although it is not a Composio provider
 * and has no connect flow: it is our own key, enriching Search Console
 * candidates with competition and volume data, and a surface saying "enabled"
 * should be able to check rather than assume. Booleans only, never the
 * credentials themselves.
 */
export function integrationsConfig() {
  return {
    googleSearchConsole: isComposioConfigured(GSC),
    googleAnalytics: isComposioConfigured(GA),
    googleMerchantCenter: isComposioConfigured(GMC),
    // A brand's Slack (#2139): the API key and the Slack auth config.
    slack: isSlackConfigured(),
    dataForSeo: Boolean(process.env.DATAFORSEO_LOGIN && process.env.DATAFORSEO_PASSWORD),
  };
}

router.get('/config', async (_req, res) => {
  return res.json(integrationsConfig());
});

// ─── Shared connect / status / disconnect ────────────────────────────────────
// Identical for every OAuth provider; only the auth config differs, which
// lives in the PROVIDERS map.

/**
 * GET /api/integrations/:provider/status
 * Resolves the live state against Composio (not just our stored row) and
 * syncs the row so teammates see the same state.
 */
router.get('/:provider/status', async (req, res) => {
  try {
    const provider = resolveProvider(req, res);
    if (!provider) return;

    if (!isComposioConfigured(provider)) {
      return res.json({ configured: false, status: 'not_configured' });
    }

    const profile = await getProfile(req.user.id);

    // The caller's own Sheets or Docs sign-in: nothing is written for the workspace.
    if (isPersonal(provider)) {
      const own = await getActiveConnection(
        provider,
        personalEntity(provider, profile.organization_id, req.user.id),
      );
      return res.json(
        own
          ? { configured: true, status: 'connected', accountId: own.id }
          : { configured: true, status: 'not_connected' },
      );
    }

    const entityId = entityIdFor(profile.organization_id);
    const active = await workspaceActiveConnection(profile.organization_id, provider, entityId);
    if (active) {
      await logFinishedSignIn(req, profile.organization_id, provider);
      await upsertConnectionRow(profile.organization_id, provider, {
        composio_account_id: active.id,
        composio_entity_id: entityId,
        status: 'connected',
      });
      return res.json({ configured: true, status: 'connected', accountId: active.id });
    }

    // No active account on Composio — reflect that in our row if it claims
    // otherwise (revoked from the Google side, expired, etc.).
    const { data: row } = await supabaseAdmin
      .from('integration_connections')
      .select('status')
      .eq('organization_id', profile.organization_id)
      .eq('provider', provider)
      .maybeSingle();

    if (row?.status === 'connected') {
      await upsertConnectionRow(profile.organization_id, provider, {
        composio_account_id: null,
        composio_entity_id: entityId,
        status: 'disconnected',
      });
    }

    return res.json({ configured: true, status: 'not_connected' });
  } catch (err) {
    req.log.error({ err }, 'integrations status error');
    return res.status(err.status || 500).json({ error: err.message });
  }
});

/**
 * POST /api/integrations/:provider/connect
 * Body: { callbackUrl } — where Composio sends the browser after consent.
 * Returns { redirectUrl } for the client to open.
 */
router.post('/:provider/connect', async (req, res) => {
  try {
    const provider = resolveProvider(req, res);
    if (!provider) return;

    if (!isComposioConfigured(provider)) return notConfigured(res, provider);

    const profile = await getProfile(req.user.id);
    // Anyone connects their own Sheets or Docs sign-in; the workspace's need a manager.
    if (!isPersonal(provider) && !WRITE_ROLES.includes(profile.role)) {
      return res.status(403).json({ error: 'Only admins and managers can connect integrations.' });
    }

    const { callbackUrl } = req.body ?? {};
    if (typeof callbackUrl !== 'string' || !/^https?:\/\//.test(callbackUrl)) {
      return res.status(400).json({ error: 'callbackUrl is required' });
    }
    // Compare origins, not prefixes — PUBLIC_APP_URL may be misconfigured
    // with a path and must still validate correctly.
    const appUrl = process.env.PUBLIC_APP_URL;
    if (appUrl) {
      try {
        if (new URL(callbackUrl).origin !== new URL(appUrl).origin) {
          return res.status(400).json({ error: 'callbackUrl must be on the app origin' });
        }
      } catch {
        return res.status(400).json({ error: 'callbackUrl is not a valid URL' });
      }
    }

    if (isPersonal(provider)) {
      const { redirectUrl } = await initiateConnection(
        provider,
        personalEntity(provider, profile.organization_id, req.user.id),
        callbackUrl,
      );
      return res.json({ redirectUrl });
    }

    const entityId = entityIdFor(profile.organization_id);
    const { redirectUrl, connectedAccountId } = await initiateConnection(
      provider,
      entityId,
      callbackUrl,
    );

    await upsertConnectionRow(profile.organization_id, provider, {
      composio_account_id: connectedAccountId,
      composio_entity_id: entityId,
      status: 'pending',
      connected_by: req.user.id,
    });

    return res.json({ redirectUrl });
  } catch (err) {
    req.log.error({ err }, 'integrations connect error');
    return res.status(err.status || 500).json({ error: err.message });
  }
});

/**
 * DELETE /api/integrations/:provider
 * Removes the connected account on Composio and resets our row.
 */
router.delete('/:provider', async (req, res) => {
  try {
    const provider = resolveProvider(req, res);
    if (!provider) return;

    if (!isComposioConfigured(provider)) return notConfigured(res, provider);

    const profile = await getProfile(req.user.id);

    // Only the caller's own Sheets or Docs sign-in: there is no one else's to reach.
    if (isPersonal(provider)) {
      const own = await listActiveConnections(
        provider,
        personalEntity(provider, profile.organization_id, req.user.id),
      );
      for (const account of own) await deleteConnection(account.id);
      return res.json({ success: true });
    }

    if (!WRITE_ROLES.includes(profile.role)) {
      return res
        .status(403)
        .json({ error: 'Only admins and managers can disconnect integrations.' });
    }

    const entityId = entityIdFor(profile.organization_id);
    const active = await workspaceActiveConnection(profile.organization_id, provider, entityId);
    if (active) {
      await deleteConnection(active.id);
    }

    const { error } = await supabaseAdmin
      .from('integration_connections')
      .delete()
      .eq('organization_id', profile.organization_id)
      .eq('provider', provider);
    if (error) throw new Error(`Failed to clear connection: ${error.message}`);
    if (active) {
      await logIntegration({
        orgId: profile.organization_id,
        actorId: req.user.id,
        provider,
        change: 'disconnected',
      });
    }

    return res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, 'integrations disconnect error');
    return res.status(err.status || 500).json({ error: err.message });
  }
});

// ─── Provider specific ───────────────────────────────────────────────────────
// Property listing differs per provider (a GSC property is a URL, a GA4
// property is a numeric id), and the query-stats sync has no Analytics
// equivalent yet, so these stay on explicit paths rather than under :provider.

const propertiesQuery = z.object({ brandId: z.guid().optional() });

/**
 * The live Composio target of the brand's sign-in for `provider`, or null
 * when it isn't connected (409). The caller checks the brand's access first;
 * this checks the sign-in's (assertSignInReach).
 */
async function brandSignIn(userId, brandId, provider) {
  const connection = await brandConnection(brandId, provider);
  if (!connection?.connected || !connection.entityId) return null;
  await assertSignInReach(userId, connection);
  const active = await getActiveConnection(
    provider,
    connection.entityId,
    connection.composioAccountId,
  );
  return active ? composioTarget(connection) : null;
}

/**
 * The Google sign-in a property list is read from, or null when it isn't
 * connected (409). Member-readable: the mapping UI is shown to everyone who
 * may see it; writes stay role-gated elsewhere.
 *   * `?brandId=`: the sign-in that brand uses (BRAND-ACCESS PR 14, 00470),
 *     for anyone who can access every brand that uses it (brandSignIn). The
 *     demo brand is everyone's sample data: it lists none.
 *   * Without one: the Account's own connection, as Settings › Integrations
 *     reads it today. That list serves every brand, so it needs All brands
 *     (BRAND-ACCESS §5.2).
 */
async function propertiesConnection(req, provider, brandId) {
  if (brandId) {
    const { brand } = await assertBrandAccess(brandId, req.user.id);
    if (brand.is_demo) return null;
    return brandSignIn(req.user.id, brand.id, provider);
  }

  await assertAllBrands(req.user.id);
  const profile = await getProfile(req.user.id);
  const entityId = entityIdFor(profile.organization_id);
  const active = await workspaceActiveConnection(profile.organization_id, provider, entityId);
  return active ? { entityId, accountId: active.id } : null;
}

/**
 * GET /api/integrations/google-search-console/properties[?brandId=…]
 * Properties visible to the connected Google account (#642): the brand's, or
 * the Account's (propertiesConnection).
 */
router.get('/google-search-console/properties', async (req, res) => {
  const parsed = propertiesQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request' });
  try {
    if (!isComposioConfigured(GSC)) return notConfigured(res, GSC);

    const connection = await propertiesConnection(req, GSC, parsed.data.brandId);
    if (!connection) {
      return res.status(409).json({ error: 'Google Search Console is not connected.' });
    }

    const properties = await listGscSites(connection);
    return res.json({ properties });
  } catch (err) {
    req.log.error({ err }, 'integrations properties error');
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

// Brand syncs started from the web app right after a property is mapped.
// Picking a property twice in quick succession must not run the same brand's
// sync twice at once.
const inFlightBrandSyncs = new Set();

/**
 * Start one brand's sync in the background, leaving the outcome to the log:
 * false when it is already running. A freshly mapped property otherwise has
 * no data until the nightly run, and suggestions built before then cannot
 * use it.
 */
function launchBrandSync(req, provider, brandId, run) {
  const key = `${provider}:${brandId}`;
  if (inFlightBrandSyncs.has(key)) return false;
  inFlightBrandSyncs.add(key);
  run({ brandId })
    .then((result) => req.log.info({ provider, brandId, result }, 'integrations brand sync done'))
    .catch((err) => req.log.error({ err, provider, brandId }, 'integrations brand sync failed'))
    .finally(() => inFlightBrandSyncs.delete(key));
  return true;
}

/** Start one brand's sync without holding the request open: answer 202 at once. */
function startBrandSync(req, res, provider, brandId, run) {
  return res.status(202).json({ started: launchBrandSync(req, provider, brandId, run) });
}

/**
 * Assert that the caller may sync the brand: they can access it, and every
 * brand that uses its sign-in (assertSignInReach), whose property the sync
 * reads through it.
 */
async function assertBrandSync(userId, brandId, provider) {
  await assertBrandAccess(brandId, userId);
  const connection = await brandConnection(brandId, provider);
  if (connection) await assertSignInReach(userId, connection);
}

const propertyBody = z.object({ property: z.string().min(1).max(2048).nullable() });

/**
 * PUT /api/integrations/{google-search-console,google-analytics}/brands/:brandId/property
 * Saves a brand's property pick (`{ property }`, null clears it) and starts
 * that brand's sync. For the admins and managers who can access the brand. A
 * property is checked against the list of the brand's own sign-in, read as
 * the property lists are (brandSignIn): a pick can't name a site or property
 * the brand's sign-in doesn't hold, and one the sign-in shares with brands
 * the caller wasn't given can't be picked at all.
 */
function propertyRoute({ provider, label, column, listIds, run }) {
  return async (req, res) => {
    const brandId = z.guid().safeParse(req.params.brandId);
    const body = propertyBody.safeParse(req.body ?? {});
    if (!brandId.success || !body.success) {
      return res.status(400).json({ error: 'Invalid request' });
    }
    try {
      if (!isComposioConfigured(provider)) return notConfigured(res, provider);

      const { brand, role } = await assertBrandAccess(brandId.data, req.user.id);
      if (!WRITE_ROLES.includes(role)) {
        return res.status(403).json({ error: 'Only admins and managers can map a property.' });
      }
      if (brand.is_demo) {
        return res.status(403).json({ error: "The demo brand's properties can't be changed." });
      }

      const { property } = body.data;
      if (property) {
        const target = await brandSignIn(req.user.id, brand.id, provider);
        if (!target) return res.status(409).json({ error: `${label} is not connected.` });
        const ids = await listIds(target);
        if (!ids.includes(property)) {
          return res.status(400).json({
            error: `That property isn't on the ${label} account this brand uses.`,
            code: 'unknown_property',
          });
        }
      }

      const { error } = await supabaseAdmin
        .from('brands')
        .update({ [column]: property })
        .eq('id', brand.id);
      if (error) throw new Error(`Failed to save the property: ${error.message}`);

      const syncStarted = property ? launchBrandSync(req, provider, brand.id, run) : false;
      return res.json({ saved: true, syncStarted });
    } catch (err) {
      req.log.error({ err }, 'integrations property save error');
      return res.status(err.status || 500).json({ error: err.message, code: err.code });
    }
  };
}

router.put(
  '/google-search-console/brands/:brandId/property',
  propertyRoute({
    provider: GSC,
    label: 'Google Search Console',
    column: 'gsc_property',
    listIds: async (target) => (await listGscSites(target)).map((site) => site.siteUrl),
    run: (args) => runGscSync(args),
  }),
);

router.put(
  '/google-analytics/brands/:brandId/property',
  propertyRoute({
    provider: GA,
    label: 'Google Analytics',
    column: 'ga_property_id',
    listIds: async (target) =>
      (await listGaProperties(target, { streams: false })).map((p) => p.propertyId),
    run: (args) => runGaSync(args),
  }),
);

/**
 * POST /api/integrations/google-search-console/sync
 * Runs the query-stats sync for the caller's org immediately (#644) —
 * testing and first-time backfill; the daily cycle runs the same sync.
 * With `{ brandId }` in the body it syncs that brand only, in the background,
 * for someone who may (assertBrandSync); without one, every brand, so it
 * needs All brands.
 */
router.post('/google-search-console/sync', async (req, res) => {
  try {
    if (!isComposioConfigured(GSC)) return notConfigured(res, GSC);

    const profile = await getProfile(req.user.id);
    if (!WRITE_ROLES.includes(profile.role)) {
      return res.status(403).json({ error: 'Only admins and managers can trigger a sync.' });
    }

    const brandId = req.body?.brandId;
    if (brandId) {
      await assertBrandSync(req.user.id, brandId, GSC);
      return startBrandSync(req, res, GSC, brandId, runGscSync);
    }

    await assertAllBrands(req.user.id);
    const result = await runGscSync({ organizationId: profile.organization_id });
    return res.json(result);
  } catch (err) {
    req.log.error({ err }, 'integrations sync error');
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

/**
 * GET /api/integrations/google-analytics/properties[?brandId=…]
 * GA4 properties visible to the connected Google account (#694): the
 * brand's, or the Account's, as the Search Console listing above.
 */
router.get('/google-analytics/properties', async (req, res) => {
  const parsed = propertiesQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request' });
  try {
    if (!isComposioConfigured(GA)) return notConfigured(res, GA);

    const connection = await propertiesConnection(req, GA, parsed.data.brandId);
    if (!connection) {
      return res.status(409).json({ error: 'Google Analytics is not connected.' });
    }

    const properties = await listGaProperties(connection);
    return res.json({ properties });
  } catch (err) {
    req.log.error({ err }, 'integrations GA properties error');
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

/**
 * POST /api/integrations/google-analytics/sync
 * Runs the traffic sync for the caller's org immediately (#704) — testing and
 * first-time backfill; the daily cycle runs the same sync. With `{ brandId }`
 * in the body it syncs that brand only, in the background, for someone who
 * may (assertBrandSync); without one, every brand, so it needs All brands.
 */
router.post('/google-analytics/sync', async (req, res) => {
  try {
    if (!isComposioConfigured(GA)) return notConfigured(res, GA);

    const profile = await getProfile(req.user.id);
    if (!WRITE_ROLES.includes(profile.role)) {
      return res.status(403).json({ error: 'Only admins and managers can trigger a sync.' });
    }

    const brandId = req.body?.brandId;
    if (brandId) {
      await assertBrandSync(req.user.id, brandId, GA);
      return startBrandSync(req, res, GA, brandId, runGaSync);
    }

    await assertAllBrands(req.user.id);
    const result = await runGaSync({ organizationId: profile.organization_id });
    return res.json(result);
  } catch (err) {
    req.log.error({ err }, 'integrations GA sync error');
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

const pageOpportunitiesQuery = z.object({
  brandId: z.guid(),
  // Inclusive days; either may be left open ("all time" sends neither).
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  // The card shows the best ten; an export asks for every finding (AT-015).
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});

/**
 * GET /api/integrations/google-analytics/page-opportunities?brandId=…&from=…&to=…
 * The AI Traffic page's "Pages AI engines aren't sending traffic to" for the
 * range the page shows (AT-002): valuable pages with no AI visit from
 * Analytics or the tracking snippet in it. Reads synced data only, so it
 * needs no Composio call, and any member of the brand's org may read it.
 */
router.get('/google-analytics/page-opportunities', async (req, res) => {
  const parsed = pageOpportunitiesQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request' });
  const { brandId, from, to, limit } = parsed.data;

  try {
    await assertBrandAccess(brandId, req.user.id);
    const result = await detectPageOpportunitiesInWindow(brandId, {
      since: from ?? null,
      until: to ?? null,
      ...(limit ? { limit } : {}),
    });
    return res.json(result);
  } catch (err) {
    if (!err.status) req.log.error({ err }, 'integrations GA page opportunities error');
    return res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

// ─── A brand's own Google sign-in (BRAND-ACCESS PR 15) ──────────────────────
// Brand settings › Integrations. Anyone who can access the brand reads it;
// an admin or manager who can access it changes it (§3.3). Every brand uses
// the Account's sign-in until one of these changes it.

const brandParams = z.object({ brandId: z.guid() });
const accountBody = z.object({ accountId: z.guid() });

/** The brand, for someone who may read it; with `write`, change it too. */
async function brandFor(req, { write = false, columns } = {}) {
  const parsed = brandParams.safeParse(req.params);
  if (!parsed.success) throw Object.assign(new Error('Invalid request'), { status: 400 });
  const { brand, role } = await assertBrandAccess(parsed.data.brandId, req.user.id, { columns });
  if (write && !WRITE_ROLES.includes(role)) {
    throw Object.assign(new Error('Only admins and managers can change integrations.'), {
      status: 403,
    });
  }
  // The demo brand is everyone's sample data: it connects nothing.
  if (write && brand.is_demo) {
    throw Object.assign(new Error('The sample brand connects nothing.'), { status: 409 });
  }
  return brand;
}

/** A Google product the brand may connect on its own, or null (404). */
function brandProvider(req, res) {
  const provider = resolveProvider(req, res);
  if (!provider) return null;
  if (!BRAND_GOOGLE_PROVIDERS.includes(provider)) {
    res.status(404).json({ error: 'Unknown integration provider.' });
    return null;
  }
  return provider;
}

/**
 * The caller's own live Sheets, Docs or Notion account, or null: `accountId` when it
 * is named (the one the export dialog was opened for), else the first.
 */
function ownAccount(provider, brand, userId, accountId = null) {
  return getActiveConnection(
    provider,
    personalEntity(provider, brand.organization_id, userId),
    accountId,
  );
}

/**
 * GET /api/integrations/google-sheets/brands/:brandId/status
 * Whether this brand's reports can go to Sheets, and the caller's own
 * account to send them with. Any member of the brand: the export carries
 * only what they can already download as CSV.
 */
router.get('/google-sheets/brands/:brandId/status', async (req, res) => {
  try {
    const brand = await brandFor(req);
    const configured = !brand.is_demo && isComposioConfigured(SHEETS);
    const own = configured ? await ownAccount(SHEETS, brand, req.user.id) : null;
    return res.json({ configured, accountId: own?.id ?? null });
  } catch (err) {
    return res.status(err.status || 500).json({ error: 'Sheet status unavailable.' });
  }
});

/**
 * POST /api/integrations/google-sheets/brands/:brandId/export
 * Body: { accountId, title, values, spreadsheetId? }. Writes the rows to a new
 * spreadsheet, or a new tab of `spreadsheetId`, in the caller's own Drive.
 */
router.post('/google-sheets/brands/:brandId/export', async (req, res) => {
  try {
    const brand = await brandFor(req);
    if (brand.is_demo || !isComposioConfigured(SHEETS)) {
      return res.status(409).json({ error: 'Google Sheets is unavailable.' });
    }
    const input = sheetExportBody.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'Invalid export.' });
    // Only the caller's own account: another one's id finds nothing here.
    const own = await ownAccount(SHEETS, brand, req.user.id, input.data.accountId);
    if (!own) {
      return res.status(409).json({ error: 'Connect your own Google Sheets account first.' });
    }
    const url = await exportSheet(own.id, input.data);
    void logExportSent({
      orgId: brand.organization_id,
      brandId: brand.id,
      actorId: req.user.id,
      app: 'google-sheets',
      // The first row is the table's header.
      rows: Math.max(0, input.data.values.length - 1),
    });
    return res.json({ url });
  } catch (err) {
    // Provider errors may include request data. Never echo or log their payload.
    return res.status(err.status || 502).json({ error: 'Sheet export failed.' });
  }
});

/**
 * GET /api/integrations/google-docs/brands/:brandId/status
 * Whether this brand's briefs and drafts can go to Google Docs, and the
 * caller's own account to send them with. Any member of the brand: a Doc
 * carries only what they can already download as Word.
 */
router.get('/google-docs/brands/:brandId/status', async (req, res) => {
  try {
    const brand = await brandFor(req);
    const configured = !brand.is_demo && isComposioConfigured(DOCS);
    const own = configured ? await ownAccount(DOCS, brand, req.user.id) : null;
    return res.json({ configured, accountId: own?.id ?? null });
  } catch (err) {
    return res.status(err.status || 500).json({ error: 'Doc status unavailable.' });
  }
});

/**
 * POST /api/integrations/google-docs/brands/:brandId/doc
 * Body: { accountId, title, blocks }. Creates a new Doc in the caller's own
 * Drive, every time: none is ever written over.
 */
router.post('/google-docs/brands/:brandId/doc', async (req, res) => {
  try {
    const brand = await brandFor(req);
    if (brand.is_demo || !isComposioConfigured(DOCS)) {
      return res.status(409).json({ error: 'Google Docs is unavailable.' });
    }
    const input = docExportBody.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'Invalid document.' });
    // Only the caller's own account: another one's id finds nothing here.
    const own = await ownAccount(DOCS, brand, req.user.id, input.data.accountId);
    if (!own) {
      return res.status(409).json({ error: 'Connect your own Google Docs account first.' });
    }
    const url = await exportDoc(own.id, input.data);
    void logExportSent({
      orgId: brand.organization_id,
      brandId: brand.id,
      actorId: req.user.id,
      app: 'google-docs',
    });
    return res.json({ url });
  } catch (err) {
    // Provider errors may include the document's text. Never echo or log their payload.
    return res.status(err.status || 502).json({ error: 'Doc export failed.' });
  }
});

/**
 * GET /api/integrations/notion/brands/:brandId/status
 * Whether this brand's briefs and drafts can go to Notion, and the caller's
 * own account to send them with. Any member of the brand: a page carries
 * only what they can already download as Word.
 */
router.get('/notion/brands/:brandId/status', async (req, res) => {
  try {
    const brand = await brandFor(req);
    const configured = !brand.is_demo && isComposioConfigured(NOTION);
    const own = configured ? await ownAccount(NOTION, brand, req.user.id) : null;
    return res.json({ configured, accountId: own?.id ?? null });
  } catch (err) {
    return res.status(err.status || 500).json({ error: 'Notion status unavailable.' });
  }
});

/**
 * POST /api/integrations/notion/brands/:brandId/page
 * Body: { accountId, title, blocks }. Creates a new private page in the
 * caller's own Notion workspace, every time: none is ever written over.
 */
router.post('/notion/brands/:brandId/page', async (req, res) => {
  try {
    const brand = await brandFor(req);
    if (brand.is_demo || !isComposioConfigured(NOTION)) {
      return res.status(409).json({ error: 'Notion is unavailable.' });
    }
    const input = notionExportBody.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: 'Invalid page.' });
    // Only the caller's own account: another one's id finds nothing here.
    const own = await ownAccount(NOTION, brand, req.user.id, input.data.accountId);
    if (!own) {
      return res.status(409).json({ error: 'Connect your own Notion account first.' });
    }
    const url = await exportNotionPage(own.id, input.data);
    void logExportSent({
      orgId: brand.organization_id,
      brandId: brand.id,
      actorId: req.user.id,
      app: 'notion',
    });
    return res.json({ url });
  } catch (err) {
    // Provider errors may include the page's text. Never echo or log their payload.
    return res.status(err.status || 502).json({ error: 'Notion export failed.' });
  }
});

function sendError(req, res, err, what) {
  if (!err.status) req.log.error({ err }, what);
  return res.status(err.status || 500).json({ error: err.message, code: err.code });
}

/**
 * GET /api/integrations/brands/:brandId
 * The brand's Google sign-ins, and the ones it could use instead: per
 * product, the sign-in it uses (connected or not, and whether it is the
 * Account's own) and the connected sign-ins brands the person reaches use.
 * No token, entity or Composio id leaves.
 */
router.get('/brands/:brandId', async (req, res) => {
  try {
    const brand = await brandFor(req, { columns: 'gsc_property, ga_property_id' });
    const brandIds = await reachableBrandIds(req.user.id, brand.organization_id);
    const products = await Promise.all(
      BRAND_GOOGLE_PROVIDERS.map(async (provider) => {
        const [current, usable] = await Promise.all([
          brandConnection(brand.id, provider),
          usableAccounts(brand.organization_id, provider, brandIds),
        ]);
        const own = usable.find((a) => a.accountId === current?.accountId);
        return {
          provider,
          configured: isComposioConfigured(provider),
          // The brand's property: the Search Console site or GA4 property id.
          property:
            (provider === 'google-analytics' ? brand.ga_property_id : brand.gsc_property) ?? null,
          current: current
            ? {
                accountId: current.accountId,
                label: current.label,
                status: current.status,
                connected: current.connected,
                accountLevel: own?.accountLevel ?? false,
                connectedBy: own?.connectedBy ?? null,
                connectedAt: own?.connectedAt ?? null,
              }
            : null,
          usable: usable.map(
            ({ accountId, label, accountLevel, connectedBy, connectedAt, brandIds: ids }) => ({
              accountId,
              label,
              accountLevel,
              connectedBy,
              connectedAt,
              brandIds: ids,
            }),
          ),
        };
      }),
    );
    return res.json({ brandId: brand.id, products });
  } catch (err) {
    return sendError(req, res, err, 'brand integrations read error');
  }
});

/** A brand's Google sign-in, in the activity log (00602). */
function logBrandSignIn(brand, userId, provider, change) {
  return logIntegration({
    orgId: brand.organization_id,
    brandId: brand.id,
    actorId: userId,
    provider,
    change,
  });
}

/**
 * POST /api/integrations/:provider/brands/:brandId/use  { accountId }
 * "Use the same account as {brand}" (D6): the brand uses another brand's
 * connected sign-in, or the Account's, from now on.
 */
router.post('/:provider/brands/:brandId/use', async (req, res) => {
  try {
    const provider = brandProvider(req, res);
    if (!provider) return;
    const body = accountBody.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: 'Invalid request' });
    const brand = await brandFor(req, { write: true });
    // Reading through the target sign-in lists the properties of every brand
    // that uses it, so the caller needs each of them (assertSignInReach).
    await assertSignInReach(req.user.id, { accountId: body.data.accountId });
    const brandIds = await reachableBrandIds(req.user.id, brand.organization_id);
    await useAccountForBrand(
      { brand, provider, accountId: body.data.accountId, brandIds },
      { deleteRemote: deleteConnection },
    );
    await logBrandSignIn(brand, req.user.id, provider, 'connected');
    return res.json({ success: true });
  } catch (err) {
    return sendError(req, res, err, 'brand integration use error');
  }
});

/**
 * POST /api/integrations/:provider/brands/:brandId/connect  { callbackUrl }
 * "Connect another Google account": a login of the brand's own. Returns the
 * address to open and the new sign-in's id, which /activate takes once the
 * person has signed in.
 */
router.post('/:provider/brands/:brandId/connect', async (req, res) => {
  try {
    const provider = brandProvider(req, res);
    if (!provider) return;
    if (!isComposioConfigured(provider)) return notConfigured(res, provider);
    const brand = await brandFor(req, { write: true });
    const { callbackUrl } = req.body ?? {};
    if (typeof callbackUrl !== 'string' || !/^https?:\/\//.test(callbackUrl)) {
      return res.status(400).json({ error: 'callbackUrl is required' });
    }
    const appUrl = process.env.PUBLIC_APP_URL;
    if (appUrl) {
      try {
        if (new URL(callbackUrl).origin !== new URL(appUrl).origin) {
          return res.status(400).json({ error: 'callbackUrl must be on the app origin' });
        }
      } catch {
        return res.status(400).json({ error: 'callbackUrl is not a valid URL' });
      }
    }
    const started = await startBrandAccount(
      {
        brand,
        provider,
        userId: req.user.id,
        entityId: entityIdFor(brand.organization_id),
      },
      {
        initiate: (entityId) =>
          initiateConnection(provider, entityId, callbackUrl, { allowMultiple: true }),
        deleteRemote: deleteConnection,
      },
    );
    return res.json(started);
  } catch (err) {
    return sendError(req, res, err, 'brand integration connect error');
  }
});

/**
 * POST /api/integrations/:provider/brands/:brandId/activate  { accountId }
 * Whether the brand's new login is done: { status: 'connected' } once
 * Composio says it is active (and the brand uses it), else 'pending'.
 */
router.post('/:provider/brands/:brandId/activate', async (req, res) => {
  try {
    const provider = brandProvider(req, res);
    if (!provider) return;
    if (!isComposioConfigured(provider)) return notConfigured(res, provider);
    const body = accountBody.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: 'Invalid request' });
    const brand = await brandFor(req, { write: true });
    const status = await activateBrandAccount(
      { brand, provider, accountId: body.data.accountId, userId: req.user.id },
      { status: connectedAccountStatus, deleteRemote: deleteConnection },
    );
    if (status === 'connected') await logBrandSignIn(brand, req.user.id, provider, 'connected');
    return res.json({ status });
  } catch (err) {
    return sendError(req, res, err, 'brand integration activate error');
  }
});

/**
 * DELETE /api/integrations/:provider/brands/:brandId
 * Disconnect on the brand's card: the brand uses no sign-in for the
 * product. Its own login goes when no other brand uses it; the Account's
 * stays for the other brands.
 */
router.delete('/:provider/brands/:brandId', async (req, res) => {
  try {
    const provider = brandProvider(req, res);
    if (!provider) return;
    const brand = await brandFor(req, { write: true });
    await removeBrandAccount({ brand, provider }, { deleteRemote: deleteConnection });
    await logBrandSignIn(brand, req.user.id, provider, 'disconnected');
    return res.json({ success: true });
  } catch (err) {
    return sendError(req, res, err, 'brand integration disconnect error');
  }
});

export default router;
