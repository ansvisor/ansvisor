import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { saveCmsCredentials } from '../lib/cms/credentials.js';
import { GhostError, checkSite, parseAdminKey, siteAddress } from '../lib/cms/ghost.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's Ghost connection for Send to CMS (#2157; 00698). Members read a
 * brand's connection; admins and managers connect the brand's site with an
 * Admin API key, and disconnect:
 *   GET    /api/cms/brands/:brandId/ghost                       the connection, or none
 *   POST   /api/cms/brands/:brandId/ghost { siteUrl, adminKey } connect, or replace the key
 *   DELETE /api/cms/brands/:brandId/ghost                       disconnect
 * The key passes through here once: it is checked with the site, then sealed
 * by the API (lib/cms/credentials.js). It is never stored in the clear,
 * logged or sent back.
 */

const router = Router();

const PROVIDER = 'ghost';
const COLUMNS = 'id, brand_id, status, site_url, site_name, created_at, updated_at';

const connectInput = z.object({
  siteUrl: z.string().trim().min(1).max(2048),
  // `<24-character id>:<hex secret>`, as Ghost shows the Admin API key.
  adminKey: z.string().trim().min(40).max(300),
});

async function connectionOf(id) {
  const { data, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select(COLUMNS)
    .eq('brand_id', id)
    .eq('provider', PROVIDER)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** The connection as the web shows it: never the key. */
const shape = (row) =>
  row
    ? {
        status: row.status,
        siteUrl: row.site_url,
        siteName: row.site_name,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const GHOST_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof GhostError) {
    return res.status(GHOST_STATUS[err.code] ?? 409).json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with Ghost', code: 'failed' });
}

// The API keeps Ghost's key encrypted, under CONNECTOR_CREDENTIALS_KEY.
const notConfigured = (res) =>
  res.status(503).json({ error: 'Ghost is not set up on this server.', code: 'not_configured' });

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/ghost', async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    await assertBrandAccess(id, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(id)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms ghost read error');
  }
});

// POST — connect the brand's site, or replace its key: checked with the site first.
router.post('/brands/:brandId/ghost', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: 'Enter the site’s API URL and its Admin API key.', code: 'invalid' });
  }
  try {
    const writer = await assertWriter(id, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const site = siteAddress(parsed.data.siteUrl);
    const key = parseAdminKey(parsed.data.adminKey);
    const { siteName } = await checkSite(site, key);
    const { data: row, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .upsert(
        {
          brand_id: id,
          provider: PROVIDER,
          site_url: site,
          site_name: siteName,
          status: 'connected',
          connected_by: req.user.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'brand_id,provider' },
      )
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    try {
      await saveCmsCredentials(
        row.id,
        { adminKey: `${key.id}:${key.secret}` },
        {
          setBy: req.user.id,
        },
      );
    } catch (err) {
      // Connected without its key, a send would use the one it replaced, on the new site.
      await supabaseAdmin
        .from('brand_cms_connections')
        .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
        .eq('id', row.id);
      throw err;
    }
    await logCmsConnection({
      orgId: writer?.orgId,
      brandId: id,
      actorId: req.user.id,
      provider: PROVIDER,
      connected: true,
      site: row?.site_name ?? siteName ?? site,
    });
    return res.json({ connection: shape(row) });
  } catch (err) {
    return fail(req, res, err, 'cms ghost connect error');
  }
});

// DELETE — disconnect: the row goes, its key with it. Ghost has no call to revoke a key.
router.delete('/brands/:brandId/ghost', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    const writer = await assertWriter(id, req.user.id);
    const row = await connectionOf(id);
    if (!row) return res.json({ success: true });
    const { error } = await supabaseAdmin.from('brand_cms_connections').delete().eq('id', row.id);
    if (error) throw new Error(error.message);
    await logCmsConnection({
      orgId: writer?.orgId,
      brandId: id,
      actorId: req.user.id,
      provider: PROVIDER,
      connected: false,
      site: row.site_name ?? row.site_url,
    });
    // The person deletes the integration (or regenerates the key) in Ghost.
    return res.json({ success: true });
  } catch (err) {
    return fail(req, res, err, 'cms ghost disconnect error');
  }
});

export default router;
