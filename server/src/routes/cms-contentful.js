import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { readCmsCredentials, saveCmsCredentials } from '../lib/cms/credentials.js';
import {
  BODY_TYPES,
  ContentfulError,
  TEXT_TYPES,
  checkSpace,
  idOf,
  listContentTypes,
  readContentType,
  regionOf,
  tokenOf,
} from '../lib/cms/contentful.js';
import { liveUrlOf } from '../lib/cms/github-markdown.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's Contentful space for Send to CMS (#2158; 00699). Members read a
 * brand's connection; admins and managers connect a space with a personal
 * access token, pick the content type and its fields pages go to, and
 * disconnect:
 *   GET    /api/cms/brands/:brandId/contentful                                          the connection, or none
 *   POST   /api/cms/brands/:brandId/contentful { spaceId, environment, region, token }  connect, or replace the token
 *   GET    /api/cms/brands/:brandId/contentful/content-types                            the environment's content types
 *   PUT    /api/cms/brands/:brandId/contentful { contentTypeId, fields, liveUrl }       where pages go
 *   DELETE /api/cms/brands/:brandId/contentful                                          disconnect
 * The token passes through here once: it is checked with Contentful, then
 * sealed by the API (lib/cms/credentials.js). It is never stored in the
 * clear, logged or sent back.
 */

const router = Router();

const PROVIDER = 'contentful';
const COLUMNS =
  'id, brand_id, status, site_id, site_name, collection_id, collection_name, field_map, created_at, updated_at';
/** brand_cms_connections.field_map's own limit (00283). */
const FIELD_MAP_BYTES = 2048;
/** The page's parts a field can take, and the field types each takes. */
const ROLES = {
  title: TEXT_TYPES,
  body: BODY_TYPES,
  slug: TEXT_TYPES,
  excerpt: TEXT_TYPES,
  metaTitle: TEXT_TYPES,
  metaDescription: TEXT_TYPES,
};

const id = z.string().trim().min(1).max(64);
const connectInput = z.object({
  spaceId: id,
  environment: id.default('master'),
  region: z.enum(['us', 'eu']).default('us'),
  token: z.string().trim().min(20).max(300),
});
const optionalField = z.string().trim().max(64).default('');
const settingsInput = z.object({
  contentTypeId: id,
  fields: z.object({
    title: id,
    body: id,
    slug: optionalField,
    excerpt: optionalField,
    metaTitle: optionalField,
    metaDescription: optionalField,
  }),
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
        spaceId: row.site_id,
        spaceName: row.site_name,
        environment: row.field_map?.environment ?? 'master',
        region: regionOf(row.field_map?.region),
        contentTypeId: row.collection_id,
        contentTypeName: row.collection_name,
        fields: fieldsOf(row.field_map),
        bodyType: row.field_map?.fields?.body?.type ?? null,
        liveUrl: row.field_map?.liveUrl ?? null,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const CONTENTFUL_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof ContentfulError) {
    return res
      .status(CONTENTFUL_STATUS[err.code] ?? 409)
      .json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with Contentful', code: 'failed' });
}

const notConfigured = (res) =>
  res
    .status(503)
    .json({ error: 'Contentful is not set up on this server.', code: 'not_configured' });
const notConnected = (res) =>
  res.status(404).json({ error: 'Contentful isn’t connected.', code: 'not_found' });

/** The connection's space, environment and region. */
const targetOf = (row) => ({
  region: regionOf(row.field_map?.region),
  space: row.site_id,
  environment: row.field_map?.environment ?? 'master',
});

/** The connection's token, or a 409 asking to connect again. */
async function storedToken(row) {
  const token = (await readCmsCredentials(row.id).catch(() => null))?.token;
  if (!token) {
    throw new ContentfulError(
      'auth_failed',
      'The Contentful token can’t be read. Connect Contentful again.',
    );
  }
  return token;
}

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/contentful', async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    await assertBrandAccess(brandId, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(brandId)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms contentful read error');
  }
});

// POST — connect the brand's space, or replace its token: checked with Contentful first.
router.post('/brands/:brandId/contentful', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Enter the space id, its environment and a personal access token.',
      code: 'invalid',
    });
  }
  try {
    const writer = await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const space = idOf(parsed.data.spaceId, 'space id');
    const environment = idOf(parsed.data.environment, 'environment');
    const region = parsed.data.region;
    const token = tokenOf(parsed.data.token);
    const { spaceName, locale } = await checkSpace({ region, space, environment }, token);
    const before = await connectionOf(brandId);
    // The same space and environment keep the content type and fields picked.
    const same =
      before &&
      before.site_id === space &&
      (before.field_map?.environment ?? 'master') === environment &&
      regionOf(before.field_map?.region) === region;
    const fieldMap = same
      ? { ...before.field_map, locale }
      : { region, environment, locale, fields: {}, liveUrl: before?.field_map?.liveUrl ?? null };
    const { data: row, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .upsert(
        {
          brand_id: brandId,
          provider: PROVIDER,
          site_id: space,
          site_name: spaceName,
          collection_id: same ? before.collection_id : null,
          collection_name: same ? before.collection_name : null,
          field_map: fieldMap,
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
      // Connected without its token, a send would use the one it replaced, on the new space.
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
      site: row?.site_name ?? space,
    });
    return res.json({ connection: shape(row) });
  } catch (err) {
    return fail(req, res, err, 'cms contentful connect error');
  }
});

// GET — the environment's content types, to pick where pages go (admins and managers).
router.get('/brands/:brandId/contentful/content-types', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const row = await connectionOf(brandId);
    if (!row) return notConnected(res);
    return res.json({
      contentTypes: await listContentTypes(targetOf(row), await storedToken(row)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms contentful content types error');
  }
});

// PUT — where pages go: the content type and its fields, checked with Contentful.
router.put('/brands/:brandId/contentful', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = settingsInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Pick a content type, its title and body fields, and the live address.',
      code: 'invalid',
    });
  }
  const { contentTypeId, fields, liveUrl } = parsed.data;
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
    await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const row = await connectionOf(brandId);
    if (!row) return notConnected(res);
    const type = await readContentType(targetOf(row), await storedToken(row), contentTypeId);
    const picked = {};
    const used = new Set();
    for (const [role, types] of Object.entries(ROLES)) {
      const fieldId = fields[role];
      if (!fieldId) continue;
      const field = type.fields.find((f) => f.id === fieldId);
      if (!field || !types.has(field.type) || used.has(fieldId)) {
        return res.status(400).json({
          error:
            'A field picked isn’t in the content type, takes another kind of value, or is picked twice.',
          code: 'invalid_field',
          field: role,
        });
      }
      used.add(fieldId);
      picked[role] = { id: field.id, type: field.type };
    }
    const fieldMap = { ...row.field_map, fields: picked, liveUrl };
    if (Buffer.byteLength(JSON.stringify(fieldMap), 'utf8') > FIELD_MAP_BYTES) {
      return res.status(400).json({ error: 'Those settings are too long.', code: 'invalid' });
    }
    const { data: saved, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .update({
        collection_id: type.id,
        collection_name: type.name || type.id,
        field_map: fieldMap,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return res.json({ connection: shape(saved) });
  } catch (err) {
    return fail(req, res, err, 'cms contentful settings error');
  }
});

// DELETE — disconnect: the row and its token go. The person revokes the token in Contentful.
router.delete('/brands/:brandId/contentful', cmsLimiter, async (req, res) => {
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
      site: row.site_name ?? row.site_id,
    });
    return res.json({ success: true });
  } catch (err) {
    return fail(req, res, err, 'cms contentful disconnect error');
  }
});

export default router;
