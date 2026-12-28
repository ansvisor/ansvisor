import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { getOrgPlan, requireFeature } from '../lib/plan-guard.js';
import { isLanguageCode } from '../lib/languages.js';
import { FUNNEL_STAGES, SUGGESTION_STAGES } from '../lib/suggestion-funnel-stage.js';
import {
  IMPORTS_PER_DAY,
  LEFT_OUT_GROUP,
  MAX_OFFERED_GROUPS,
  PROMPTS_PER_GROUP,
  PROMPTS_PER_KEYWORD,
  PROMPT_LENGTHS,
  ROUNDS_PER_DAY,
  importCaps,
} from '../lib/keyword-groups.js';
import { MAX_NEW_TOPICS, TOPIC_NAME_MAX } from '../lib/keyword-topics.js';
import { catalogItems } from '../lib/keyword-catalog.js';
import { MAX_REMOVED, listKeywords, removeKeywords } from '../lib/keyword-list.js';
import { MAX_PER_PICK, MAX_PICKS, pickedGroups } from '../lib/keyword-picks.js';
import { writePrompts } from '../lib/prompt-writing.js';
import {
  brandImports,
  countWaiting,
  dropUnwritten,
  groupImport,
  importStages,
  isRunning,
  readOffer,
  writeRound,
  roundPrompts,
} from '../lib/keyword-import-job.js';

/**
 * Keyword imports (#3645, 00666, 00731): Prompts › Suggestions › Find New
 * Prompts › Your own keywords.
 *
 *   - POST /api/keyword-imports { brandId, fileName?, language?, stages?, promptsPerGroup }:
 *     an import started, its keywords to come; `stages` are the funnel stages
 *     its prompts may have (all three for Auto). A brand starts at most
 *     IMPORTS_PER_DAY a day (429 imports_per_day);
 *   - PUT /api/keyword-imports/:id/chunks/:seq { keywords: [{ text, volume }] }:
 *     a chunk of its keywords, at most MAX_CHUNK, MAX_CHUNKS chunks;
 *   - POST /api/keyword-imports/:id/start: its keywords are all in; they are
 *     grouped in the background (202), with no model, and wait;
 *   - POST /api/keyword-imports/:id/next { groups?: [{ id, stage, prompts?, topicId?, newTopic?, catalog? }], perKeyword?, length? }: a round
 *     of writing, the only step that calls a model: the groups named, each at
 *     its stage (null: the model picks), prompts (at most the plan's cap together), topic and category or product of the
 *     brand's catalog (null: none), among the ones the round offers;
 *     without a body, every one that starts ticked. It counts toward the
 *     brand's ROUNDS_PER_DAY (429 rounds_per_day);
 *     With { keywords: [{ text, prompts }], length? } instead: prompts for
 *     keywords the person picked from the brand's list, used ones too;
 *   - GET /api/keyword-imports/list?brandId=&q=&state=all|used|unused&page=:
 *     the brand's keywords over all its lists (keyword-list.js), most searched
 *     first, a page at a time, with the prompts written for each;
 *   - POST /api/keyword-imports/remove { brandId, keywords: [text] }: takes
 *     keywords out of the brand's list (409 running while a round writes);
 *   - POST /api/keyword-imports/:id/stop: the running round stops after its
 *     calls in flight; what they wrote stays;
 *   - GET /api/keyword-imports/:id: where it stands, its groups, and the ones
 *     the next round offers (`round`).
 *   - GET /api/keyword-imports?brandId=: the brand's latest import.
 *
 * Every id in a path is read within the caller's organization and brands
 * (the import's brand, checked with assertBrandAccess); one that isn't the
 * caller's is not found, and a group's id only counts within its import.
 * Admins and managers start, write and stop, as every prompt suggestion
 * generator; members read.
 */

const router = Router();

const MAX_CHUNK = 5_000;
// 50,000 keywords (the web's MAX_KEYWORD_ROWS) in parts small enough for a
// Next server action's 1 MB body: the web sends 2,500 at a time.
const MAX_CHUNKS = 20;
const REFUSAL = 'Only admins and managers can write prompts from keywords.';
const HOUR_MS = 3600 * 1000;
/** Keywords of an offered group the web shows. */
const SAMPLE = 5;

const createBody = z.object({
  brandId: z.guid(),
  fileName: z.string().trim().max(255).optional(),
  language: z.string().refine(isLanguageCode).optional(),
  stages: z.array(z.enum(FUNNEL_STAGES)).min(1).max(3).optional(),
  // The web before 00731 sends one stage, or "balanced".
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

// A round's groups; together they want no more prompts than the plan's cap (pickGroups).
const nextBody = z.object({
  // Prompts for each keyword, when the person wants some of every one.
  perKeyword: z.literal(PROMPTS_PER_KEYWORD).optional(),
  length: z.enum(PROMPT_LENGTHS).optional(),
  // Keywords of the list to write for, in place of groups.
  keywords: z
    .array(
      z.object({
        text: z.string().min(1).max(200),
        prompts: z.number().int().min(1).max(MAX_PER_PICK),
      }),
    )
    .min(1)
    .max(MAX_PICKS)
    .refine((list) => new Set(list.map((k) => k.text)).size === list.length)
    .optional(),
  groups: z
    .array(
      z.object({
        id: z.guid(),
        stage: z.enum(FUNNEL_STAGES).nullable(),
        // The prompts it gets; 0: none this round, and it keeps its place.
        // Without it, the import's prompts a group.
        prompts: z.number().int().min(0).max(500).optional(),
        // Its topic, when the person changed it: one of the brand's, or a new one's name.
        topicId: z.guid().optional(),
        newTopic: z.string().trim().min(1).max(TOPIC_NAME_MAX).optional(),
        // What it is about in the catalog, when the person changed it; null: nothing.
        catalog: z
          .object({ kind: z.enum(['category', 'product']), id: z.guid() })
          .nullable()
          .optional(),
      }),
    )
    .min(1)
    .max(MAX_OFFERED_GROUPS)
    .optional(),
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

const dayAgo = () => new Date(Date.now() - 24 * HOUR_MS).toISOString();

/** Counts a round toward the brand's day: its id; null past ROUNDS_PER_DAY. */
async function claimRound(imp) {
  const { count, error } = await supabaseAdmin
    .from('keyword_import_rounds')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', imp.brand_id)
    .gte('started_at', dayAgo());
  if (error) throw error;
  if ((count ?? 0) >= ROUNDS_PER_DAY) return null;
  const { data, error: insertError } = await supabaseAdmin
    .from('keyword_import_rounds')
    .insert({ import_id: imp.id, brand_id: imp.brand_id })
    .select('id')
    .single();
  if (insertError) throw insertError;
  return data.id;
}

/** Whether the brand may send one more list to be grouped today. */
async function importsLeft(brandId) {
  const { count, error } = await supabaseAdmin
    .from('keyword_imports')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .gte('created_at', dayAgo());
  if (error) throw error;
  return (count ?? 0) < IMPORTS_PER_DAY;
}

/**
 * Moves the import from one status to the next as its work starts; false
 * when another click moved it first, so no work runs twice.
 */
async function begin(imp, from, to) {
  const startedAt = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from('keyword_imports')
    .update({ status: to, work_started_at: startedAt, stop_reason: null, updated_at: startedAt })
    .eq('id', imp.id)
    .eq('status', from)
    .select('id');
  if (error) throw error;
  return (data ?? []).length > 0;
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
    const { brandId, fileName, language, stages, stage, promptsPerGroup } = parsed.data;
    const { orgId } = await assertBrandAccess(brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (!(await importsLeft(brandId))) {
      return res.status(429).json({ error: 'Ten lists a day', code: 'imports_per_day' });
    }
    // Lists sent but never started keep no keywords past an hour.
    await dropUnwritten(brandId, {
      before: new Date(Date.now() - HOUR_MS).toISOString(),
      statuses: ['uploading'],
    });
    const { data, error } = await supabaseAdmin
      .from('keyword_imports')
      .insert({
        organization_id: orgId,
        brand_id: brandId,
        created_by: req.user.id,
        file_name: fileName ?? null,
        language: language ?? null,
        stages: stages ? FUNNEL_STAGES.filter((s) => stages.includes(s)) : null,
        stage: stages ? null : (stage ?? null),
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

router.post('/:id/start', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (imp.status !== 'uploading' || !(await begin(imp, 'uploading', 'grouping')))
      return res.status(409).json({ error: 'Already started', code: 'started' });
    groupImport({ ...imp, status: 'grouping' }).catch((err) =>
      req.log.error({ err }, 'keyword import grouping error'),
    );
    return res.status(202).json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'keyword import start error');
  }
});

/**
 * The offered group with the topic picked for it: one of the brand's, a new
 * one the list makes already, or its own name as one more while the list may
 * (MAX_NEW_TOPICS, `names` holds them). Null: not one it may have.
 * `topic_set`: the person changed it, so every prompt stays under it.
 */
function withTopic(group, pick, offer, names) {
  if (pick.topicId) {
    const topic = offer.topics.find((t) => t.id === pick.topicId);
    if (!topic) return null;
    const topic_set = topic.id !== group.topic_id;
    return { ...group, topic_id: topic.id, topic_name: topic.name, topic_set };
  }
  if (!pick.newTopic) return group;
  if (!names.has(pick.newTopic)) {
    if (pick.newTopic !== group.own_topic || names.size >= MAX_NEW_TOPICS) return null;
    names.add(pick.newTopic);
  }
  const topic_set = Boolean(group.topic_id) || pick.newTopic !== group.topic_name;
  return { ...group, topic_id: null, topic_name: pick.newTopic, topic_set };
}

/**
 * The groups with the catalog items picked for them, read by brand: an id
 * that isn't one of the brand's own live items gives null.
 */
async function withItems(imp, groups, picks) {
  const pickOf = new Map((picks ?? []).map((p) => [p.id, p.catalog]));
  const items = [...pickOf.values()].filter(Boolean);
  const itemOf = items.length ? await catalogItems(imp.brand_id, items) : null;
  const changed = groups.map((g) => {
    const pick = pickOf.get(g.id);
    if (pick === undefined) return g;
    return { ...g, catalog: pick && itemOf(pick.kind, pick.id), catalog_changed: true };
  });
  return changed.some((g) => g.catalog_changed && g.catalog === undefined) ? null : changed;
}

/**
 * The groups a round writes, from the ones offered: `picks`, each at its
 * stage and topic, or without them every one that starts ticked. `code` refuses.
 */
function pickGroups(imp, offer, picks) {
  const offered = offer.groups;
  if (!picks) {
    const groups = offered
      .filter((g) => g.ticked)
      .slice(0, Math.max(1, Math.floor(offer.prompts / imp.prompts_per_group)));
    return groups.length ? { groups, skipped: [] } : { status: 409, code: 'no_groups' };
  }
  const pickOf = new Map(picks.map((p) => [p.id, p]));
  const names = new Set(offer.newTopics);
  const allowed = importStages(imp);
  if (picks.some((p) => p.stage && !allowed.includes(p.stage)))
    return { status: 400, code: 'invalid' };
  const groups = offered
    .filter((g) => pickOf.has(g.id))
    .map((g) => {
      const pick = pickOf.get(g.id);
      return withTopic({ ...g, stage: pick.stage, want: pick.prompts }, pick, offer, names);
    });
  // One not offered (another import's, past the plan's cap, or written
  // meanwhile), or a topic it can't have, such as one deleted meanwhile.
  if (groups.length !== pickOf.size || groups.includes(null))
    return { status: 409, code: 'groups_changed' };
  const most = Math.max(1, Math.floor(offer.prompts / imp.prompts_per_group));
  const writing = groups
    .filter((g) => g.want !== 0)
    // The web before 00758 names no prompts and may send every group offered.
    .filter((g, i) => g.want !== undefined || i < most);
  if (!writing.length) return { status: 409, code: 'no_groups' };
  const total = writing.reduce((sum, g) => sum + (g.want ?? imp.prompts_per_group), 0);
  if (total > offer.prompts) return { status: 409, code: 'groups_changed' };
  return { groups: writing, skipped: offered.filter((g) => !pickOf.has(g.id)) };
}

const CHANGED = { status: 409, code: 'groups_changed' };

/** What a round of groups writes, as writeRound takes it; `refused` when it can't be. */
async function groupWork(imp, { groups: picks, perKeyword }) {
  const offer = await readOffer(imp);
  const { groups: kept, skipped, status, code } = pickGroups(imp, offer, picks);
  if (code) return { refused: { status, code } };
  const groups = await withItems(
    imp,
    kept,
    picks?.filter((p) => p.prompts !== 0),
  );
  // A category or product gone meanwhile, or never the brand's.
  return groups ? { groups, skipped, perKeyword } : { refused: CHANGED };
}

/** The same for keywords the person picked from the brand's list, within the plan's cap for a round. */
async function keywordWork(imp, picks) {
  const { prompts: cap } = importCaps(await getOrgPlan(imp.organization_id));
  if (picks.reduce((sum, p) => sum + p.prompts, 0) > cap) return { refused: CHANGED };
  // Their groups may be other lists': no round of one of those runs beside it.
  if ((await brandImports(imp.brand_id)).some(isRunning))
    return { refused: { status: 409, code: 'running' } };
  return (await pickedGroups(imp, picks)) ?? { refused: CHANGED };
}

/**
 * Starts a round on the month's allowance (lib/prompt-writing.js), cut to
 * what is left of it. Resolves once it may write; the round goes on in the
 * background. Rejects, with the round not started, when it may write nothing.
 */
function startRound(req, imp, work) {
  return new Promise((held, refused) => {
    writePrompts(
      {
        orgId: imp.organization_id,
        brandId: imp.brand_id,
        source: 'keywords',
        prompts: roundPrompts(imp, work.groups),
        held,
      },
      async (most) => ({
        value: null,
        written: await writeRound({ ...imp, status: 'writing' }, { ...work, most }),
      }),
    ).catch((err) => {
      if (!err.status) req.log.error({ err }, 'keyword import round error');
      refused(err);
    });
  });
}

router.post('/:id/next', requireFeature('prompt_suggestions'), async (req, res) => {
  try {
    const parsed = nextBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (imp.status !== 'ready')
      return res.status(409).json({ error: 'Not ready', code: 'not_ready' });
    if (isRunning(imp)) return res.status(409).json({ error: 'Already running', code: 'running' });
    const { refused, ...work } = parsed.data.keywords
      ? await keywordWork(imp, parsed.data.keywords)
      : await groupWork(imp, parsed.data);
    if (refused) {
      const { status, code } = refused;
      return res.status(status).json({ error: 'Invalid groups', code });
    }
    const round = await claimRound(imp);
    if (!round)
      return res
        .status(429)
        .json({ error: `${ROUNDS_PER_DAY} rounds a day`, code: 'rounds_per_day' });
    if (!(await begin(imp, 'ready', 'writing'))) {
      // Another click started it first: this one's round is given back.
      await supabaseAdmin.from('keyword_import_rounds').delete().eq('id', round);
      return res.status(409).json({ error: 'Already running', code: 'running' });
    }
    try {
      await startRound(req, imp, { ...work, length: parsed.data.length });
    } catch (error) {
      // Nothing is written this month, or writing is off: as if it wasn't asked.
      await supabaseAdmin.from('keyword_import_rounds').delete().eq('id', round);
      await supabaseAdmin
        .from('keyword_imports')
        .update({ status: 'ready', work_started_at: null })
        .eq('id', imp.id);
      throw error;
    }
    return res.status(202).json({ ok: true });
  } catch (error) {
    return fail(req, res, error, 'keyword import next error');
  }
});

router.post('/:id/stop', async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if (!isRunning(imp)) return res.json({ ok: true });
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
  'id, brand_id, file_name, language, stage, stages, prompts_per_group, status, stop_reason, work_started_at, keywords, covered, used, groups, topic_groups, groups_written, prompts_written, with_volume, created_at';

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
    const latest = data?.[0];
    return res.json({
      import: latest ? { ...latest, groups_waiting: await countWaiting(latest) } : null,
    });
  } catch (error) {
    return fail(req, res, error, 'keyword import list error');
  }
});

const listQuery = z.object({
  brandId: z.guid(),
  q: z.string().max(200).default(''),
  state: z.enum(['all', 'used', 'unused']).default('all'),
  page: z.coerce.number().int().min(0).max(10_000).default(0),
});

router.get('/list', async (req, res) => {
  try {
    const parsed = listQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brandId, ...asked } = parsed.data;
    const { orgId } = await assertBrandAccess(brandId, req.user.id);
    const [found, plan] = await Promise.all([listKeywords(brandId, asked), getOrgPlan(orgId)]);
    // Prompts a round writes at most, for what the person asks.
    return res.json({ ...found, prompts: importCaps(plan).prompts });
  } catch (error) {
    return fail(req, res, error, 'keyword list read error');
  }
});

const removeBody = z.object({
  brandId: z.guid(),
  keywords: z.array(z.string().min(1).max(200)).min(1).max(MAX_REMOVED),
});

router.post('/remove', async (req, res) => {
  try {
    const parsed = removeBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid request', code: 'invalid' });
    const { brandId, keywords } = parsed.data;
    await assertBrandAccess(brandId, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, REFUSAL, 'prompts');
    if ((await brandImports(brandId)).some(isRunning))
      return res.status(409).json({ error: 'A round is running', code: 'running' });
    return res.json({ removed: await removeKeywords(brandId, keywords) });
  } catch (error) {
    return fail(req, res, error, 'keyword list remove error');
  }
});

router.get('/:id', async (req, res) => {
  try {
    const imp = await readImport(req.params.id, req.user.id);
    const { data: groups, error } = await supabaseAdmin
      .from('keyword_import_groups')
      .select('id, key, label, topic_id, rank, size, volume, other, status, prompts, keywords')
      .eq('import_id', imp.id)
      .neq('key', LEFT_OUT_GROUP)
      .order('rank')
      .limit(1000);
    if (error) throw error;
    const pick = Object.fromEntries(PUBLIC_COLUMNS.split(', ').map((c) => [c, imp[c]]));
    const waiting = await countWaiting(imp);
    const offer = imp.status === 'ready' && !isRunning(imp) ? await readOffer(imp) : null;
    return res.json({
      import: { ...pick, groups_waiting: waiting, running: isRunning(imp) },
      round: offer && {
        max: offer.max,
        prompts: offer.prompts,
        stages: importStages(imp),
        topics: offer.topics,
        newTopics: offer.newTopics,
        maxNewTopics: MAX_NEW_TOPICS,
        catalog: offer.hasCatalog,
        groups: offer.groups.map((g) => ({
          id: g.id,
          label: g.label,
          size: g.size,
          distinct: g.distinct,
          volume: g.volume,
          other: g.other,
          stage: g.stage,
          topicId: g.topic_id,
          topicName: g.topic_name,
          ownTopic: g.own_topic,
          catalog: g.catalog,
          ticked: g.ticked,
          sample: (g.keywords ?? []).slice(0, SAMPLE).map((k) => k.text),
        })),
      },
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
