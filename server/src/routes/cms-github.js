import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { assertBrandAccess } from '../lib/access.js';
import { logCmsConnection } from '../lib/activity-log.js';
import { credentialsConfigured } from '../lib/catalog/credentials.js';
import { readCmsCredentials, saveCmsCredentials } from '../lib/cms/credentials.js';
import {
  GitHubError,
  branchHead,
  checkRepository,
  listBranches,
  repositoryOf,
} from '../lib/cms/github.js';
import { defaultSettings, githubSettings, pathProblem } from '../lib/cms/github-markdown.js';
import { cmsLimiter } from '../middleware/rate-limiter.js';
import { assertWriter, brandOf } from './cms.js';

/**
 * A brand's GitHub repository for Send to CMS (#3473; 00695). Members read
 * a brand's connection; admins and managers connect a repository with a
 * fine-grained access token limited to it, pick where pages go, and
 * disconnect:
 *   GET    /api/cms/brands/:brandId/github                     the connection, or none
 *   POST   /api/cms/brands/:brandId/github { repository, token } connect, or replace the token
 *   GET    /api/cms/brands/:brandId/github/branches            the repository's branches
 *   PUT    /api/cms/brands/:brandId/github { settings }         where pages go
 *   DELETE /api/cms/brands/:brandId/github                     disconnect
 * The token passes through here once: it is checked with GitHub, then
 * sealed by the API (lib/cms/credentials.js). It is never stored in the
 * clear, logged or sent back.
 */

const router = Router();

const PROVIDER = 'github';
const COLUMNS =
  'id, brand_id, status, site_url, site_name, account, field_map, created_at, updated_at';
/** brand_cms_connections.field_map's own limit (00283). */
const FIELD_MAP_BYTES = 2048;

const connectInput = z.object({
  repository: z.string().trim().min(3).max(200),
  token: z.string().trim().min(20).max(300),
});
const settingsInput = z.object({ settings: githubSettings });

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

/** Where pages go, as kept: null until they're valid. */
function settingsOf(row) {
  const { expiresAt: _expiresAt, ...rest } = row?.field_map ?? {};
  const parsed = githubSettings.safeParse(rest);
  return parsed.success ? parsed.data : null;
}

/** The connection as the web shows it: never the token. */
const shape = (row) =>
  row
    ? {
        status: row.status,
        repository: row.site_name,
        repositoryUrl: row.site_url,
        account: row.account,
        settings: settingsOf(row),
        tokenExpiresAt:
          typeof row.field_map?.expiresAt === 'string' ? row.field_map.expiresAt : null,
        connectedAt: row.created_at,
        updatedAt: row.updated_at,
      }
    : null;

const GITHUB_STATUS = { invalid: 400, unreachable: 502, failed: 502 };

/** Answers a failure; logged by name only, since a message may quote what the person typed. */
function fail(req, res, err, what) {
  if (err instanceof GitHubError) {
    return res.status(GITHUB_STATUS[err.code] ?? 409).json({ error: err.message, code: err.code });
  }
  if (err?.status && err.status < 500) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code ?? (err.status === 404 ? 'not_found' : 'forbidden'),
    });
  }
  req.log.error({ err: { name: err?.name } }, what);
  return res.status(500).json({ error: 'Something went wrong with GitHub', code: 'failed' });
}

const notConfigured = (res) =>
  res.status(503).json({ error: 'GitHub is not set up on this server.', code: 'not_configured' });

/** The brand's own site, for the live address a new connection starts with. */
async function primaryDomain(brandId) {
  const { data } = await supabaseAdmin
    .from('brand_domains')
    .select('domain')
    .eq('brand_id', brandId)
    .eq('is_primary', true)
    .limit(1);
  const domain = data?.[0]?.domain;
  return typeof domain === 'string' && /^[a-z0-9.-]+$/i.test(domain) ? domain : null;
}

/** The connection's token, or a 409 asking to connect again. */
async function tokenOf(row) {
  const token = row ? (await readCmsCredentials(row.id).catch(() => null))?.token : null;
  if (!token) {
    throw new GitHubError('auth_failed', 'The GitHub token can’t be read. Connect GitHub again.');
  }
  return token;
}

// GET — the brand's connection, for every member (Settings, the Send dialog).
router.get('/brands/:brandId/github', async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    await assertBrandAccess(id, req.user.id);
    return res.json({
      configured: credentialsConfigured(),
      connection: shape(await connectionOf(id)),
    });
  } catch (err) {
    return fail(req, res, err, 'cms github read error');
  }
});

// POST — connect the brand's repository, or replace its token: checked with GitHub first.
router.post('/brands/:brandId/github', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  const parsed = connectInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Enter the repository (owner/name) and a fine-grained access token.',
      code: 'invalid',
    });
  }
  try {
    const writer = await assertWriter(id, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const repo = repositoryOf(parsed.data.repository);
    const { token } = parsed.data;
    const checked = await checkRepository(repo, token);
    const fullName = checked.fullName;
    const before = await connectionOf(id);
    // The same repository keeps where its pages went; another starts from its default branch.
    const kept =
      before && String(before.site_name).toLowerCase() === fullName.toLowerCase()
        ? settingsOf(before)
        : null;
    const settings =
      kept ?? defaultSettings({ branch: checked.defaultBranch, domain: await primaryDomain(id) });
    const { data: row, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .upsert(
        {
          brand_id: id,
          provider: PROVIDER,
          site_url: `https://github.com/${fullName}`,
          site_name: fullName,
          account: checked.account,
          field_map: { ...settings, expiresAt: checked.expiresAt },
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
      // Connected without its token, a send would use the one it replaced, on the new repository.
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
      site: fullName,
    });
    const branches = await listBranches(repo, token).catch(() => []);
    return res.json({ connection: shape(row), branches, kept: Boolean(kept) });
  } catch (err) {
    return fail(req, res, err, 'cms github connect error');
  }
});

// GET — the repository's branches, to pick the one pages go into (admins and managers).
router.get('/brands/:brandId/github/branches', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  try {
    await assertWriter(id, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const row = await connectionOf(id);
    if (!row) return res.status(404).json({ error: 'GitHub isn’t connected.', code: 'not_found' });
    const branches = await listBranches(repositoryOf(row.site_name), await tokenOf(row));
    return res.json({ branches });
  } catch (err) {
    return fail(req, res, err, 'cms github branches error');
  }
});

// PUT — where pages go: the branch is checked with GitHub, the paths here.
router.put('/brands/:brandId/github', cmsLimiter, async (req, res) => {
  const id = brandOf(req, res);
  if (!id) return;
  const parsed = settingsInput.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Check the branch, folder, file name, live address and front matter keys.',
      code: 'invalid',
    });
  }
  const { settings } = parsed.data;
  const problem = pathProblem(settings);
  if (problem) return res.status(400).json({ error: problem, code: 'invalid_path' });
  try {
    await assertWriter(id, req.user.id);
    if (!credentialsConfigured()) return notConfigured(res);
    const row = await connectionOf(id);
    if (!row) return res.status(404).json({ error: 'GitHub isn’t connected.', code: 'not_found' });
    await branchHead(repositoryOf(row.site_name), await tokenOf(row), settings.branch);
    const fieldMap = { ...settings, expiresAt: row.field_map?.expiresAt ?? null };
    if (Buffer.byteLength(JSON.stringify(fieldMap), 'utf8') > FIELD_MAP_BYTES) {
      return res.status(400).json({ error: 'Those settings are too long.', code: 'invalid' });
    }
    const { data: saved, error } = await supabaseAdmin
      .from('brand_cms_connections')
      .update({ field_map: fieldMap, updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .select(COLUMNS)
      .single();
    if (error) throw new Error(error.message);
    return res.json({ connection: shape(saved) });
  } catch (err) {
    return fail(req, res, err, 'cms github settings error');
  }
});

// DELETE — disconnect: the row and its token go. GitHub has no call to revoke a fine-grained token.
router.delete('/brands/:brandId/github', cmsLimiter, async (req, res) => {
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
      site: row.site_name,
    });
    return res.json({ success: true });
  } catch (err) {
    return fail(req, res, err, 'cms github disconnect error');
  }
});

export default router;
