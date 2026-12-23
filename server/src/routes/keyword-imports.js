import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { requireFeature } from '../lib/plan-guard.js';
import { isLanguageCode } from '../lib/languages.js';
import { SUGGESTION_STAGES } from '../lib/suggestion-funnel-stage.js';
import { PROMPTS_PER_GROUP, ROUNDS_PER_DAY } from '../lib/keyword-groups.js';
import { STALE_WORK_MS, groupImport, writeRound } from '../lib/keyword-import-job.js';

/**
 * Keyword imports (#3645, 00659): Prompts › Suggestions › Import.
 *
 *   - POST /api/keyword-imports { brandId, fileName?, language?, stage?, promptsPerGroup }:
 *     an import started, its keywords to come; a round of writing counts
 *     toward the brand's ROUNDS_PER_DAY here (429 rounds past it);
 *   - PUT /api/keyword-imports/:id/chunks/:seq { keywords: [{ text, volume }] }:
 *     a chunk of its keywords, at most MAX_CHUNK, MAX_CHUNKS chunks;
 *   - POST /api/keyword-imports/:id/start: its keywords are all in; they are
 *     grouped and the first round written, in the background (202);
 *   - POST /api/keyword-imports/:id/next: another round, the next groups;
 *   - POST /api/keyword-imports/:id/stop: the running round stops after its
 *     calls in flight; what they wrote stays;
 *   - GET /api/keyword-imports/:id: where it stands, and its groups.
 *   - GET /api/keyword-imports?brandId=: the brand's latest import.
 *
 * Every id in a path is read within the caller's organization and brands
 * (the import's brand, checked with assertBrandAccess); one that isn't the
 * caller's is not found. Admins and managers start, write and stop, as every
 * prompt suggestion generator; members read.
 */

const router = Router();

const MAX_CHUNK = 5_000;
// 50,000 keywords (the web's MAX_KEYWORD_ROWS) in parts small enough for a
// Next server action's 1 MB body: the web sends 2,500 at a time.
const MAX_CHUNKS = 20;
const REFUSAL = 'Only admins and managers can import keywords.';

const createBody = z.object({
  brandId: z.guid(),
  fileName: z.string().trim().max(255).optional(),
  language: z.string().refine(isLanguageCode).optional(),
  stage: z.enum(SUGGESTION_STAGES).optional(),
  promptsPerGroup: z.literal(PROMPTS_PER_GROUP).default(5),
});

const chunkBody = z.object({
  keywords: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(200),
        volume: z.number().int().min(0).max(1e12).nullable(),
      }),
    )
    .min(1)
    .max(MAX_CHUNK),
});

/** The import, read within the caller's access: its brand's, in their organization. */
async function readImport(id, userId) {
  if (!z.guid().safeParse(id).success) throw Object.assign(new Error('Not found'), { status: 404 });
  const { data, error } = await supabaseAdmin
    .from('keyword_imports')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw Object.assign(new Error('Not found'), { status: 404 });
  const { orgId } = await assertBrandAccess(data.brand_id, userId);
  if (orgId !== data.organization_id) throw Object.assign(new Error('Not found'), { status: 404 });
  return data;
}

/** Whether a round runs: work_started_at set and not stale. */
const running = (imp) =>
  imp.work_started_at && Date.now() - new Date(imp.work_started_at).getTime() < STALE_WORK_MS;

/** Counts a round toward the brand's day; false past ROUNDS_PER_DAY. */
async function claimRound(imp) {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error } = await supabaseAdmin
    .from('keyword_import_rounds')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', imp.brand_id)
    .gte('started_at', since);
  if (error) throw error;
  if ((count ?? 0) >= ROUNDS_PER_DAY) return false;
  const { error: insertError } = await supabaseAdmin
    .from('keyword_import_rounds')
    .insert({ import_id: imp.id, brand_id: imp.brand_id });
  if (insertError) throw insertError;
  return true;
}

const fail = (req, res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) req.log.error({ err: error }, label);
  return res
    .status(status)
    .json({ error: status === 500 ? 'Failed' : error.message, code: error.code });
};

router.post('/', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const parsed = createBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brandId, fileName, language, stage, promptsPerGroup } = parsed.data;
    const { orgId } = await assertBrandAccess(brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    const { data, error } = await supabaseAdmin
      .from('keyword_imports')
      .insert({
        organization_id: orgId,
        brand_id: brandId,
        created_by: req.user.id,
        file_name: fileName ?? null,
        language: language ?? null,
        stage: stage ?? null,
        prompts_per_group: promptsPerGroup,
      })
      .select('id')
      .single();
    if (error) throw error;
    return res.status(201).json({ id: data.id });
  } catch (error) {
    return fail(req, res, error, 'keyword import create error');
  }
});

router.put('/:id/chunks/:seq', async (req, res) => {
  try {
    const seq = Number(req.params.seq);
    const parsed = chunkBody.safeParse(req.body ?? {});
    if (!Number.isInteger(seq) || seq < 0 || seq >= MAX_CHUNKS || !parsed.success) {
      return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    }
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (imp.status !== 'uploading')
      return res.status(409).json({ error: 'Already started', code: 'started' });
    const { error } = await supabaseAdmin
      .from('keyword_import_chunks')
      .upsert({ import_id: imp.id, seq, keywords: parsed.data.keywords });
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'keyword import chunk error');
  }
});

/** Starts work in the background and answers 202; the row says it runs. */
async function startWork(req, res, imp, work) {
  if (running(imp)) return res.status(409).json({ error: 'Already running', code: 'running' });
  if (!(await claimRound(imp))) {
    return res.status(429).json({ error: 'Three rounds a day', code: 'rounds_per_day' });
  }
  const startedAt = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from('keyword_imports')
    .update({
      work_started_at: startedAt,
      stop_reason: null,
      updated_at: startedAt,
      ...work.fields,
    })
    .eq('id', imp.id);
  if (error) throw error;
  work
    .run({ ...imp, ...work.fields })
    .catch((err) => req.log.error({ err }, 'keyword import work error'));
  return res.status(202).json({ ok: true });
}

router.post('/:id/start', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (imp.status !== 'uploading')
      return res.status(409).json({ error: 'Already started', code: 'started' });
    return await startWork(req, res, imp, { fields: { status: 'grouping' }, run: groupImport });
  } catch (error) {
    return fail(req, res, error, 'keyword import start error');
  }
});

router.post('/:id/next', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (imp.status !== 'ready')
      return res.status(409).json({ error: 'Not ready', code: 'not_ready' });
    return await startWork(req, res, imp, {
      fields: { status: 'writing' },
      run: (i) => writeRound(i),
    });
  } catch (error) {
    return fail(req, res, error, 'keyword import next error');
  }
});

router.post('/:id/stop', async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (!running(imp)) return res.json({ ok: true });
    const { error } = await supabaseAdmin
      .from('keyword_imports')
      .update({ stop_reason: 'stopped', updated_at: new Date().toISOString() })
      .eq('id', imp.id);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'keyword import stop error');
  }
});

const PUBLIC_COLUMNS =
  'id, brand_id, file_name, language, stage, prompts_per_group, status, stop_reason, work_started_at, keywords, covered, groups, topic_groups, groups_written, prompts_written, with_volume, created_at';

router.get('/', async (req, res) => {
  try {
    const brandId = String(req.query.brandId ?? '');
    if (!z.guid().safeParse(brandId).success)
      return res.status(400).json({ error: 'Invalid request' });
    const { orgId } = await assertBrandAccess(brandId, req.user.id);
    const { data, error } = await supabaseAdmin
      .from('keyword_imports')
      .select(PUBLIC_COLUMNS)
      .eq('brand_id', brandId)
      .eq('organization_id', orgId)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) throw error;
    return res.json({ import: data?.[0] ?? null });
  } catch (error) {
    return fail(req, res, error, 'keyword import list error');
  }
});

router.get('/:id', async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    const { data: groups, error } = await supabaseAdmin
      .from('keyword_import_groups')
      .select('id, key, label, topic_id, rank, size, volume, other, status, prompts, keywords')
      .eq('import_id', imp.id)
      .order('rank')
      .limit(1000);
    if (error) throw error;
    const pick = Object.fromEntries(PUBLIC_COLUMNS.split(', ').map((c) => [c, imp[c]]));
    return res.json({
      import: { ...pick, running: Boolean(running(imp)) },
      groups: (groups ?? []).map(({ keywords, ...g }) => ({
        ...g,
        sample: (keywords ?? []).slice(0, 8),
      })),
    });
  } catch (error) {
    return fail(req, res, error, 'keyword import read error');
  }
});

export default router;
