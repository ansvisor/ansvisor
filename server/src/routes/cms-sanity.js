import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { readCmsCredentials, saveCmsCredentials } from '../lib/cms/credentials.js';
import { liveUrlOf } from '../lib/cms/github-markdown.js';
import {
  SanityError,
  checkWrite,
  datasetOf,
  isFieldName,
  listTypes,
  projectIdOf,
  readType,
  tokenOf,
  typeOf,
} from '../lib/cms/sanity.js';
import { targetOf } from '../lib/cms/sanity-delivery.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's Sanity project for Send to CMS (#2160; 00738). Members read a
 * brand's connection; admins and managers connect a project's dataset with an
 * API token, pick the document type and its fields pages go to, and
 * disconnect:
 *   GET    /api/cms/brands/:brandId/sanity                                 the connection, or none
 *   POST   /api/cms/brands/:brandId/sanity { projectId, dataset, token }   connect, or replace the token
 *   GET    /api/cms/brands/:brandId/sanity/types                           the document types in use
 *   GET    /api/cms/brands/:brandId/sanity/types/:type                     one type's fields, as its documents fill them
 *   PUT    /api/cms/brands/:brandId/sanity { typeId, fields, bodyFormat, liveUrl }   where pages go
 *   DELETE /api/cms/brands/:brandId/sanity                                 disconnect
 * The token passes through here once: it is checked with Sanity, then
 * sealed by the API (lib/cms/credentials.js). It is never stored in the
 * clear, logged or sent back.
 */

const router = Router();

const PROVIDER = 'sanity';
const COLUMNS =
  'id, brand_id, status, site_id, account, site_name, collection_id, collection_name, field_map, created_at, updated_at';
/** brand_cms_connections.field_map's limit (00283), less the spaces Postgres writes in it. */
const FIELD_MAP_BYTES = 1900;
/**
 * The page's parts a field can take, and the kinds of field each takes. The
 * first is what a typed field is, when no document shows it.
 */
const ROLES = {
  title: ['text'],
  body: ['blocks', 'text'],
  slug: ['slug', 'text'],
  excerpt: ['text'],
  metaTitle: ['text'],
  metaDescription: ['text'],
  jsonLd: ['text'],
};

const id = z.string().trim().min(1).max(64);
const connectInput = z.object({
  projectId: z.string().trim().min(1).max(100),
  dataset: z.string().trim().min(1).max(100),
  token: z.string().trim().min(1).max(2000),
});
const optionalField = z.string().trim().max(64).default('');
const settingsInput = z.object({
  typeId: z.string().trim().min(1).max(120),
  fields: z.object({
    title: id,
    body: id,
    slug: optionalField,
    excerpt: optionalField,
    metaTitle: optionalField,
    metaDescription: optionalField,
    jsonLd: optionalField,
  }),
  // What a body field no document shows takes: Portable Text, or text (Markdown).
  bodyFormat: z.enum(['blocks', 'text']).default('blocks'),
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
        projectId: row.site_id,
        dataset: row.account,
        typeId: row.collection_id,
        fields: fieldsOf(row.field_map),
        bodyFormat: row.field_map?.fields?.body?.type === 'text' ? 'text' : 'blocks',
        liveUrl: row.field_map?.liveUrl ?? null,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const SANITY_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof SanityError) {
    return res.status(SANITY_STATUS[err.code] ?? 409).json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with Sanity', code: 'failed' });
}

const notConfigured = (res) =>
  res.status(503).json({ error: 'Sanity is not set up on this server.', code: 'not_configured' });
const notConnected = (res) =>
  res.status(404).json({ error: 'Sanity isn’t connected.', code: 'not_found' });

/** The connection's token, or a 409 asking to connect again. */
async function storedToken(row) {
  const token = (await readCmsCredentials(row.id).catch(() => null))?.token;
  if (!token) {
    throw new SanityError('auth_failed', 'The Sanity token can’t be read. Connect Sanity again.');
  }
  return token;
}

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/sanity', async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    await assertBrandAccess(brandId, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(brandId)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms sanity read error');
  }
});

// POST — connect the brand's project, or replace its token: checked with Sanity first.
router.post('/brands/:brandId/sanity', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Enter the Sanity project id, the dataset and an API token.',
      code: 'invalid',
    });
  }
  try {
    const writer = await assertWriter(brandId, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const target = {
      projectId: projectIdOf(parsed.data.projectId),
      dataset: datasetOf(parsed.data.dataset),
    };
    const token = tokenOf(parsed.data.token);
    // Reading its document types checks the project, the dataset and the token.
    await listTypes(target, token);
    const before = await connectionOf(brandId);
    // The same dataset keeps the document type and fields picked.
    const same = before?.site_id === target.projectId && before?.account === target.dataset;
    const name = `${target.projectId}/${target.dataset}`;
    const { data: row, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .upsert(
        {
          brand_id: brandId,
          provider: PROVIDER,
          site_id: target.projectId,
          account: target.dataset,
          site_name: name,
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
      // Connected without its token, a send would use the one it replaced, on the new project.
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
      site: name,
    });
    return res.json({ connection: shape(row) });
  } catch (err) {
    return fail(req, res, err, 'cms sanity connect error');
  }
});

/** The brand's site and token, for a route that reads its document types; answers and gives null otherwise. */
async function signedIn(req, res, brandId) {
  await assertWriter(brandId, req.user.id);
  if (!credentialsConfigured()) return void notConfigured(res);
  const row = await connectionOf(brandId);
  if (!row) return void notConnected(res);
  return { row, token: await storedToken(row) };
}

// GET — the document types the dataset holds, to pick where pages go (admins and managers).
router.get('/brands/:brandId/sanity/types', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    return res.json({ types: await listTypes(targetOf(signed.row), signed.token) });
  } catch (err) {
    return fail(req, res, err, 'cms sanity types error');
  }
});

// GET — one document type's fields. None when it has no document yet: the person types them.
router.get('/brands/:brandId/sanity/types/:type', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  try {
    const signed = await signedIn(req, res, brandId);
    if (!signed) return;
    const type = await readType(targetOf(signed.row), signed.token, typeOf(req.params.type));
    return res.json({ type });
  } catch (err) {
    return fail(req, res, err, 'cms sanity type error');
  }
});

// PUT — where pages go: the document type and its fields, checked against its documents, and
// that the token may write a draft of it.
router.put('/brands/:brandId/sanity', cmsLimiter, async (req, res) => {
  const brandId = brandOf(req, res);
  if (!brandId) return;
  const parsed = settingsInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Pick a document type, its title and body fields, and the live address.',
      code: 'invalid',
    });
  }
  const { typeId, fields, bodyFormat, liveUrl } = parsed.data;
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
    const target = targetOf(row);
    const type = await readType(target, token, typeId);
    const picked = {};
    const used = new Set();
    for (const [role, kinds] of Object.entries(ROLES)) {
      const fieldId = fields[role];
      if (!fieldId) continue;
      // What the documents show stands; a field none of them fills is taken as typed.
      const seen = type.fields.find((f) => f.id === fieldId);
      const kind = seen?.type ?? (role === 'body' ? bodyFormat : kinds[0]);
      if (!isFieldName(fieldId) || !kinds.includes(kind) || used.has(fieldId)) {
        return res.status(400).json({
          error:
            'A field picked isn’t a field’s name, takes another kind of value, or is picked twice.',
          code: 'invalid_field',
          field: role,
        });
      }
      used.add(fieldId);
      picked[role] = { id: fieldId, type: kind };
    }
    await checkWrite(target, token, type.id);
    const fieldMap = { fields: picked, liveUrl };
    if (Buffer.byteLength(JSON.stringify(fieldMap), 'utf8') > FIELD_MAP_BYTES) {
      return res.status(400).json({ error: 'Those settings are too long.', code: 'invalid' });
    }
    const { data: saved, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .update({
        collection_id: type.id,
        collection_name: type.id,
        field_map: fieldMap,
        updated_at: new Date().toISOString(),
      })
      .eq('id', row.id)
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return res.json({ connection: shape(saved) });
  } catch (err) {
    return fail(req, res, err, 'cms sanity settings error');
  }
});

// DELETE — disconnect: the row and its token go. The person revokes the token in Sanity.
router.delete('/brands/:brandId/sanity', cmsLimiter, async (req, res) => {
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
    return fail(req, res, err, 'cms sanity disconnect error');
  }
});

export default router;
