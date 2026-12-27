import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { readCmsCredentials, saveCmsCredentials } from '../lib/cms/credentials.js';
import {
  DirectusError,
  NO_STATUS,
  checkSite,
  listCollections,
  siteAddress,
  tokenOf,
} from '../lib/cms/directus.js';
import { liveUrlOf } from '../lib/cms/github-markdown.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's Directus project for Send to CMS (#2163; 00736). Members read a
 * brand's connection; admins and managers connect a project with a static
 * token, pick the collection and its fields pages go to and what makes an
 * item a draft there, and disconnect:
 *   GET    /api/cms/brands/:brandId/directus                                          the connection, or none
 *   POST   /api/cms/brands/:brandId/directus { siteUrl, token }                       connect, or replace the token
 *   GET    /api/cms/brands/:brandId/directus/collections                              the project's collections, with their fields
 *   PUT    /api/cms/brands/:brandId/directus { collectionId, fields, status, liveUrl }  where pages go
 *   DELETE /api/cms/brands/:brandId/directus                                          disconnect
 * The token passes through here once: it is checked with Directus, then
 * sealed by the API (lib/cms/credentials.js). It is never stored in the
 * clear, logged or sent back.
 */

const router = Router();

const PROVIDER = 'directus';
const COLUMNS =
  'id, brand_id, status, site_url, site_name, collection_id, collection_name, field_map, created_at, updated_at';
/** brand_cms_connections.site_id's own limit (00283). */
const SITE_ID_MAX = 100;
/** brand_cms_connections.field_map's limit (00283), less the spaces Postgres writes in it. */
const FIELD_MAP_BYTES = 1900;
/** The page's parts a field can take, and the field types each takes (directus.js, fieldType). */
const TEXT = new Set(['string', 'text']);
const ROLES = {
  title: TEXT,
  body: new Set(['html', 'markdown', 'text']),
  slug: TEXT,
  excerpt: TEXT,
  metaTitle: TEXT,
  metaDescription: TEXT,
  jsonLd: new Set(['json', 'text']),
};

const id = z.string().trim().min(1).max(64);
const connectInput = z.object({
  siteUrl: z.string().trim().min(1).max(2048),
  token: z.string().trim().min(1).max(2000),
});
const optionalField = z.string().trim().max(64).default('');
const statusValue = z.string().min(1).max(100);
const settingsInput = z.object({
  collectionId: z.string().trim().min(1).max(100),
  fields: z.object({
    title: id,
    body: id,
    slug: optionalField,
    excerpt: optionalField,
    metaTitle: optionalField,
    metaDescription: optionalField,
    jsonLd: optionalField,
  }),
  // The field that says whether an item is live, and its values for each.
  status: z.object({ field: id, draft: statusValue, published: statusValue }),
  liveUrl: z.string().trim().min(1).max(500),
});

async function connectionOf(brandId) {
  const { data, error } = await supabaseAdmin
    .from('brand_cms_connections')
    .select(COLUMNS)
    .eq('brand_id', brandId)
    .eq('provider', PROVIDER)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** The fields picked, as the web shows them: role → field id ('' when none). */
function fieldsOf(map) {
  const out = {};
  for (const role of Object.keys(ROLES)) out[role] = map?.fields?.[role]?.id ?? '';
  return out;
}

/** The connection as the web shows it: never the token. */
const shape = (row) =>
  row
    ? {
        status: row.status,
        siteUrl: row.site_url,
        siteName: row.site_name,
        collectionId: row.collection_id,
        fields: fieldsOf(row.field_map),
        draftStatus: row.field_map?.status ?? null,
        liveUrl: row.field_map?.liveUrl ?? null,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const HTTP_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof DirectusError) {
    return res.status(HTTP_STATUS[err.code] ?? 409).json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with Directus', code: 'failed' });
}

const notConfigured = (res) =>
  res.status(503).json({ error: 'Directus is not set up on this server.', code: 'not_configured' });
const notConnected = (res) =>
  res.status(404).json({ error: 'Directus isn’t connected.', code: 'not_found' });

/** The connection's token, or a 409 asking to connect again. */
async function storedToken(row) {
  const token = (await readCmsCredentials(row.id).catch(() => null))?.token;
  if (!token) {
    throw new DirectusError(
      'auth_failed',
      'The Directus token can’t be read. Connect Directus again.',
    );
  }
  return token;
}

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/directus', async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    await assertBrandAccess(brandId, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(brandId)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms directus read error');
  }
});

// POST — connect the brand's project, or replace its token: checked with Directus first.
router.post('/brands/:brandId/directus', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: 'Enter the Directus address and a static token.', code: 'invalid' });
  }
  try {
    const writer = await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const site = siteAddress(parsed.data.siteUrl);
    const token = tokenOf(parsed.data.token);
    await checkSite(site, token);
    const before = await connectionOf(brandId);
    // The same project keeps the collection and fields picked.
    const same = before?.site_url === site;
    const { host } = new URL(site);
    const { data: row, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .upsert(
        {
          brand_id: brandId,
          provider: PROVIDER,
          site_url: site,
          site_id: host.slice(0, SITE_ID_MAX),
          site_name: host,
          collection_id: same ? before.collection_id : null,
          collection_name: same ? before.collection_name : null,
          field_map: same
            ? before.field_map
            : { fields: {}, liveUrl: before?.field_map?.liveUrl ?? null },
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
      await saveCmsCredentials(row.id, { token }, { setBy: req.user.id });
    } catch (err) {
      // Connected without its token, a send would use the one it replaced, on the new site.
      await supabaseAdmin
        .from('brand_cms_connections')
        .update({ status: 'auth_failed', updated_at: new Date().toISOString() })
        .eq('id', row.id);
      throw err;
    }
    await logCmsConnection({
      orgId: writer?.orgId,
      brandId,
      actorId: req.user.id,
      provider: PROVIDER,
      connected: true,
      site: row?.site_name ?? host,
    });
    return res.json({ connection: shape(row) });
  } catch (err) {
    return fail(req, res, err, 'cms directus connect error');
  }
});

/** The project's address and token, for a route that reads its collections; answers and gives null otherwise. */
async function signedIn(req, res, brandId) {
  await assertWriter(brandId, req.user.id);
  if (!credentialsConfigured()) return void notConfigured(res);
  const row = await connectionOf(brandId);
  if (!row) return void notConnected(res);
  return { row, token: await storedToken(row) };
}

// GET — the project's collections and their fields, to pick where pages go (admins and managers).
router.get('/brands/:brandId/directus/collections', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    const collections = await listCollections(signed.row.site_url, signed.token);
    return res.json({
      collections: collections.map(({ id: name, fields, statuses }) => ({
        id: name,
        fields,
        statuses,
      })),
    });
  } catch (err) {
    return fail(req, res, err, 'cms directus collections error');
  }
});

// PUT — where pages go: the collection, its fields and its draft status, checked with Directus.
router.put('/brands/:brandId/directus', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = settingsInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error:
        'Pick a collection, its title and body fields, its draft and published status, and the live address.',
      code: 'invalid',
    });
  }
  const { collectionId, fields, status, liveUrl } = parsed.data;
  if (!liveUrl.includes('{slug}')) {
    return res
      .status(400)
      .json({ error: 'The live address must hold {slug}.', code: 'invalid_live_url' });
  }
  try {
    liveUrlOf(liveUrl, { slug: 'sample', date: '2026-01-01' });
  } catch (err) {
    return res.status(400).json({ error: err.message, code: 'invalid_live_url' });
  }
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    const { row, token } = signed;
    const collection = (await listCollections(row.site_url, token)).find(
      (c) => c.id === collectionId,
    );
    if (!collection) {
      throw new DirectusError('not_found', 'Directus has no such collection.');
    }
    if (!collection.statuses.length) throw new DirectusError('no_status', NO_STATUS);
    const values = collection.statuses.find((s) => s.id === status.field)?.values;
    if (
      !values?.includes(status.draft) ||
      !values.includes(status.published) ||
      status.draft === status.published
    ) {
      return res.status(400).json({
        error: 'Pick the status field, and two different values of it for draft and published.',
        code: 'invalid_status',
      });
    }
    const picked = {};
    const used = new Set();
    for (const [role, types] of Object.entries(ROLES)) {
      const fieldId = fields[role];
      if (!fieldId) continue;
      const field = collection.fields.find((f) => f.id === fieldId);
      if (!field || !types.has(field.type) || used.has(fieldId)) {
        return res.status(400).json({
          error:
            'A field picked isn’t in the collection, takes another kind of value, or is picked twice.',
          code: 'invalid_field',
          field: role,
        });
      }
      used.add(fieldId);
      picked[role] = field;
    }
    const fieldMap = { key: collection.key, fields: picked, status, liveUrl };
    if (Buffer.byteLength(JSON.stringify(fieldMap), 'utf8') > FIELD_MAP_BYTES) {
      return res.status(400).json({ error: 'Those settings are too long.', code: 'invalid' });
    }
    const { data: saved, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .update({
        collection_id: collection.id,
        collection_name: collection.id,
        field_map: fieldMap,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return res.json({ connection: shape(saved) });
  } catch (err) {
    return fail(req, res, err, 'cms directus settings error');
  }
});

// DELETE — disconnect: the row and its token go. The person revokes the token in Directus.
router.delete('/brands/:brandId/directus', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const writer = await assertWriter(brandId, req.user.id);
    const row = await connectionOf(brandId);
    if (!row) return res.json({ success: true });
    const { error } = await supabaseAdmin.from('brand_cms_connections').delete().eq('id', row.id);
    if (error) throw new Error(error.message);
    await logCmsConnection({
      orgId: writer?.orgId,
      brandId,
      actorId: req.user.id,
      provider: PROVIDER,
      connected: false,
      site: row.site_name ?? row.site_url,
    });
    return res.json({ success: true });
  } catch (err) {
    return fail(req, res, err, 'cms directus disconnect error');
  }
});

export default router;
