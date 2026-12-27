import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { readCmsCredentials, saveCmsCredentials } from '../lib/cms/credentials.js';
import { liveUrlOf } from '../lib/cms/github-markdown.js';
import {
  PayloadCmsError,
  apiKeyOf,
  checkSite,
  isFieldName,
  listCollections,
  readCollection,
  siteAddress,
  slugOf,
} from '../lib/cms/payload-cms.js';
import { signOf } from '../lib/cms/payload-cms-delivery.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's Payload site for Send to CMS (#2162; 00737). Members read a
 * brand's connection; admins and managers connect a site with a user's API
 * key, pick the collection and its fields pages go to, and disconnect:
 *   GET    /api/cms/brands/:brandId/payload-cms                                    the connection, or none
 *   POST   /api/cms/brands/:brandId/payload-cms { siteUrl, usersSlug, key }        connect, or replace the key
 *   GET    /api/cms/brands/:brandId/payload-cms/collections                        the collections the key may add to, or null when not told
 *   GET    /api/cms/brands/:brandId/payload-cms/collections/:slug?field=           one of them, checked to keep drafts; `field`: names typed by the person
 *   PUT    /api/cms/brands/:brandId/payload-cms { collectionId, fields, liveUrl }  where pages go
 *   DELETE /api/cms/brands/:brandId/payload-cms                                    disconnect
 * The key passes through here once: it is checked with Payload, then sealed
 * by the API (lib/cms/credentials.js). It is never stored in the clear,
 * logged or sent back.
 */

const router = Router();

const PROVIDER = 'payload_cms';
const COLUMNS =
  'id, brand_id, status, site_url, site_name, account, collection_id, collection_name, field_map, created_at, updated_at';
/** brand_cms_connections.site_id's own limit (00283). */
const SITE_ID_MAX = 100;
/** brand_cms_connections.field_map's limit (00283), less the spaces Postgres writes in it. */
const FIELD_MAP_BYTES = 1900;
/**
 * The page's parts a field can take, and the field types each takes
 * ('unknown': rich text or JSON, not told by an empty field).
 */
const TEXT = new Set(['text']);
const ROLES = {
  title: TEXT,
  body: new Set(['richtext', 'text', 'unknown']),
  slug: TEXT,
  excerpt: TEXT,
  metaTitle: TEXT,
  metaDescription: TEXT,
  jsonLd: new Set(['json', 'text', 'unknown']),
};

const id = z.string().trim().min(1).max(200);
const connectInput = z.object({
  siteUrl: z.string().trim().min(1).max(2048),
  usersSlug: z.string().trim().max(120).default(''),
  key: z.string().trim().min(1).max(2000),
});
const optionalField = z.string().trim().max(200).default('');
const settingsInput = z.object({
  collectionId: z.string().trim().min(1).max(120),
  fields: z.object({
    title: id,
    body: id,
    slug: optionalField,
    excerpt: optionalField,
    metaTitle: optionalField,
    metaDescription: optionalField,
    jsonLd: optionalField,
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

/** The connection as the web shows it: never the key. */
const shape = (row) =>
  row
    ? {
        status: row.status,
        siteUrl: row.site_url,
        siteName: row.site_name,
        usersSlug: row.account,
        collectionId: row.collection_id,
        fields: fieldsOf(row.field_map),
        liveUrl: row.field_map?.liveUrl ?? null,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const PAYLOAD_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof PayloadCmsError) {
    return res.status(PAYLOAD_STATUS[err.code] ?? 409).json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with Payload', code: 'failed' });
}

const notConfigured = (res) =>
  res.status(503).json({ error: 'Payload is not set up on this server.', code: 'not_configured' });
const notConnected = (res) =>
  res.status(404).json({ error: 'Payload isn’t connected.', code: 'not_found' });

/** Who signs in to the connection's site, or a 409 asking to connect again. */
async function storedSign(row) {
  const sign = signOf(row, await readCmsCredentials(row.id).catch(() => null));
  if (!sign) {
    throw new PayloadCmsError(
      'auth_failed',
      'The Payload API key can’t be read. Connect Payload again.',
    );
  }
  return sign;
}

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/payload-cms', async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    await assertBrandAccess(brandId, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(brandId)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms payload read error');
  }
});

// POST — connect the brand's site, or replace its key: checked with Payload first.
router.post('/brands/:brandId/payload-cms', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: 'Enter the Payload site’s address and a user’s API key.', code: 'invalid' });
  }
  try {
    const writer = await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const site = siteAddress(parsed.data.siteUrl);
    const users = slugOf(parsed.data.usersSlug || 'users');
    const key = apiKeyOf(parsed.data.key);
    await checkSite(site, { users, key });
    const before = await connectionOf(brandId);
    // The same site keeps the collection and fields picked.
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
          account: users,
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
      await saveCmsCredentials(row.id, { key }, { setBy: req.user.id });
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
      brandId,
      actorId: req.user.id,
      provider: PROVIDER,
      connected: true,
      site: row?.site_name ?? host,
    });
    return res.json({ connection: shape(row) });
  } catch (err) {
    return fail(req, res, err, 'cms payload connect error');
  }
});

/** The brand's site and sign-in, for a route that reads its collections; answers and gives null otherwise. */
async function signedIn(req, res, brandId) {
  await assertWriter(brandId, req.user.id);
  if (!credentialsConfigured()) return void notConfigured(res);
  const row = await connectionOf(brandId);
  if (!row) return void notConnected(res);
  return { row, sign: await storedSign(row) };
}

// GET — the collections the key's user may add to (admins and managers).
// Null when Payload doesn't say: the person types the slug.
router.get('/brands/:brandId/payload-cms/collections', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    return res.json({ collections: await listCollections(signed.row.site_url, signed.sign) });
  } catch (err) {
    return fail(req, res, err, 'cms payload collections error');
  }
});

/** The field names a person typed (`?field=a&field=meta.title`), at most one a page's part. */
const typedFields = (query) =>
  [query].flat().filter((name) => typeof name === 'string' && name.trim() !== '');

// GET — one collection by its slug, with the fields found in it: refused unless it keeps drafts.
router.get('/brands/:brandId/payload-cms/collections/:slug', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    const extra = typedFields(req.query.field)
      .slice(0, 20)
      .map((name) => name.trim());
    if (!extra.every(isFieldName)) {
      return res.status(400).json({ error: 'That isn’t a field’s name.', code: 'no_field' });
    }
    const collection = await readCollection(
      signed.row.site_url,
      signed.sign,
      slugOf(req.params.slug),
      { extra },
    );
    return res.json({ collection });
  } catch (err) {
    return fail(req, res, err, 'cms payload collection error');
  }
});

// PUT — where pages go: the collection and its fields, checked with Payload to keep drafts.
router.put('/brands/:brandId/payload-cms', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = settingsInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Pick a collection, its title and body fields, and the live address.',
      code: 'invalid',
    });
  }
  const { collectionId, fields, liveUrl } = parsed.data;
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
    const { row, sign } = signed;
    const names = Object.values(fields).filter(Boolean);
    const collection = await readCollection(row.site_url, sign, collectionId, {
      extra: [...new Set(names)],
    });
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
    const fieldMap = { fields: picked, liveUrl };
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
    return fail(req, res, err, 'cms payload settings error');
  }
});

// DELETE — disconnect: the row and its key go. The person revokes the key in Payload.
router.delete('/brands/:brandId/payload-cms', cmsLimiter, async (req, res) => {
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
    return fail(req, res, err, 'cms payload disconnect error');
  }
});

export default router;
