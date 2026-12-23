import { Router } from 'express';
import { z } from 'zod';
import supabaseAdmin from '../config/supabase.js';
import { MANAGER_ROLES, assertBrandAccess, assertRole } from '../lib/access.js';
import { requireFeature } from '../lib/plan-guard.js';
import { brandSetupSchema } from '../lib/brand-setup-input.js';
import { sendTopicGapToActionCenter } from '../lib/action-center/from-topic-gap.js';
import { sendTopicOpportunityToActionCenter } from '../lib/action-center/from-topic-opportunity.js';
import { onlineStoreSignal } from '../lib/setup-buying-questions.js';
import {
  SETUP_TOPIC_COUNT,
  generateTopicIdeas,
  refreshBrandTopicIdeas,
} from '../lib/topic-ideas.js';

const router = Router();

/** Generating topic ideas costs AI: admins and managers start it (2026-10-29). */
const SUGGEST_TOPICS_REFUSAL = 'Only admins and managers can generate topic suggestions.';

/**
 * POST /api/topics/suggest
 * Body: { brandName, industry, description?, website?, language?, siteType? }
 * Returns: { topics: [{ name }] }, the SETUP_TOPIC_COUNT most important.
 *
 * An online store (siteType 'ecommerce', or no type known yet and the
 * research finds one) gets buying topics too (setup-buying-questions.js).
 */
router.post('/suggest', async (req, res) => {
  try {
    const parsed = brandSetupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.message });
    }
    const { brandName, industry, description, website, language, siteType } = parsed.data;
    await assertRole(req.user.id, MANAGER_ROLES, SUGGEST_TOPICS_REFUSAL, 'ai');

    const topics = await generateTopicIdeas({
      brandName,
      industry,
      description,
      website,
      language,
      store: onlineStoreSignal(siteType),
      count: SETUP_TOPIC_COUNT,
    });
    return res.json({ topics });
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    req.log.error({ err: error }, 'topic suggestion error');
    return res.status(500).json({
      error: 'Failed to generate topic suggestions',
      details: error.message,
    });
  }
});

/**
 * GET /api/topics/suggestions/:brandId
 * Returns the persisted suggestions still awaiting a decision (#463).
 * Never triggers generation — the Topics page load path must stay LLM-free.
 */
router.get('/suggestions/:brandId', async (req, res) => {
  try {
    await assertBrandAccess(req.params.brandId, req.user.id);
    const { data, error } = await supabaseAdmin
      .from('topic_suggestions')
      .select('*')
      .eq('brand_id', req.params.brandId)
      .eq('status', 'new')
      .order('generated_at', { ascending: false });
    if (error) throw error;
    return res.json({ suggestions: data || [] });
  } catch (error) {
    const status = error.status || 500;
    req.log.error({ err: error }, 'topic-suggestions list error');
    return res.status(status).json({ error: error.message || 'Failed to load suggestions' });
  }
});

/**
 * POST /api/topics/suggestions/:brandId/refresh
 * Generates a fresh batch with the same flow onboarding uses, then persists
 * it — excluding topics the brand already tracks and names it previously
 * dismissed or added, so decided suggestions never reappear (#463).
 *
 * An online store's catalog adds its own, first and with no model call (AC
 * plan P-8, spec §6.3): a category with products in stock that no topic
 * covers yet, named by its own name, with that category in source_data
 * (00525). Accepting one is the same as any idea: a topic of that name,
 * which the category is then linked to by its words (topic-categories.js).
 */
router.post(
  '/suggestions/:brandId/refresh',
  requireFeature('topic_suggestions'),
  async (req, res) => {
    try {
      const brandId = req.params.brandId;
      await assertBrandAccess(brandId, req.user.id);
      await assertRole(req.user.id, MANAGER_ROLES, SUGGEST_TOPICS_REFUSAL, 'ai');

      const inserted = await refreshBrandTopicIdeas(brandId, { log: req.log });
      if (!inserted) return res.status(404).json({ error: 'Brand not found' });

      return res.json({ suggestions: inserted });
    } catch (error) {
      const status = error.status || 500;
      req.log.error({ err: error }, 'topic-suggestions refresh error');
      return res.status(status).json({ error: error.message || 'Failed to generate suggestions' });
    }
  },
);

/** What a member without the role for a topic suggestion reads. */
const TOPIC_SUGGESTION_ROLE_MESSAGE =
  'Only admins and managers can accept or dismiss topic suggestions.';

/**
 * POST /api/topics/suggestions/:id/dismiss
 * Marks a suggestion dismissed; its name is excluded from future refreshes.
 * Admins and managers only, as the Topics page offers it.
 */
router.post('/suggestions/:id/dismiss', async (req, res) => {
  try {
    const { data: suggestion } = await supabaseAdmin
      .from('topic_suggestions')
      .select('brand_id')
      .eq('id', req.params.id)
      .single();
    if (!suggestion) return res.status(404).json({ error: 'Not found' });
    await assertBrandAccess(suggestion.brand_id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, TOPIC_SUGGESTION_ROLE_MESSAGE, 'prompts');

    const { error } = await supabaseAdmin
      .from('topic_suggestions')
      .update({ status: 'dismissed', updated_at: new Date().toISOString() })
      .eq('id', req.params.id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (error) {
    const status = error.status || 500;
    req.log.error({ err: error }, 'topic-suggestions dismiss error');
    return res.status(status).json({ error: error.message || 'Failed to dismiss' });
  }
});

/**
 * POST /api/topics/suggestions/:id/accept
 * Body: { topicId } — the topic the web app just created via the singular
 * createTopic action. This only records the outcome; topic creation itself
 * happens RLS-checked in the web app. Admins and managers only, as the
 * Topics page offers it.
 */
router.post('/suggestions/:id/accept', async (req, res) => {
  try {
    const { topicId } = req.body || {};
    if (!topicId) {
      return res.status(400).json({ error: 'topicId is required' });
    }
    const { data: suggestion } = await supabaseAdmin
      .from('topic_suggestions')
      .select('brand_id')
      .eq('id', req.params.id)
      .single();
    if (!suggestion) return res.status(404).json({ error: 'Not found' });
    await assertBrandAccess(suggestion.brand_id, req.user.id);
    await assertRole(req.user.id, MANAGER_ROLES, TOPIC_SUGGESTION_ROLE_MESSAGE, 'prompts');

    const { error } = await supabaseAdmin
      .from('topic_suggestions')
      .update({
        status: 'added',
        added_topic_id: topicId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', req.params.id);
    if (error) throw error;
    return res.json({ success: true });
  } catch (error) {
    const status = error.status || 500;
    req.log.error({ err: error }, 'topic-suggestions accept error');
    return res.status(status).json({ error: error.message || 'Failed to accept' });
  }
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const gapActionSchema = z.object({
  // guid, not uuid: seeded ids (e.g. the demo's) aren't RFC 4122 versions.
  competitorId: z.guid(),
  // The heat map's window and filters, so the gap is measured as it was shown.
  dayFrom: z.string().regex(DAY).optional(),
  dayTo: z.string().regex(DAY).optional(),
  models: z.array(z.string().min(1).max(100)).max(50).optional(),
  region: z.string().min(1).max(10).optional(),
});

/**
 * POST /api/topics/:id/gap-action
 * Body: { competitorId, dayFrom?, dayTo?, models?, region? }
 *
 * "Send biggest gap to Actions" on Insights (VIS-010): a Compete action to
 * close the topic's gap with the competitor leading it. Sending the same
 * topic and competitor again returns the action already open.
 */
router.post('/:id/gap-action', async (req, res) => {
  try {
    if (!z.guid().safeParse(req.params.id).success) {
      return res.status(400).json({ error: 'Invalid topic id' });
    }
    const parsed = gapActionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.message });
    }
    const { data: topic } = await supabaseAdmin
      .from('topics')
      .select('id, name, brand_id')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!topic) return res.status(404).json({ error: 'Topic not found' });
    await assertBrandAccess(topic.brand_id, req.user.id);

    const result = await sendTopicGapToActionCenter(topic, {
      ...parsed.data,
      userId: req.user.id,
    });
    return res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    const status = error.status || 500;
    req.log.error({ err: error }, 'topic gap action error');
    return res.status(status).json({
      error: 'Failed to send to the Action Center',
      details: error.message,
    });
  }
});

const opportunityActionSchema = z.object({
  // A refresh makes 25 suggestions; guid for seeded ids, as above.
  suggestionIds: z.array(z.guid()).min(1).max(25),
});

/**
 * POST /api/topics/:id/opportunity-action
 * Body: { suggestionIds }
 *
 * "Send action" on an Insights Opportunities topic (VIS-011): a Growth
 * action to capture the demand of the topic's suggested prompts. Sending the
 * same topic again returns the action already open.
 */
router.post('/:id/opportunity-action', async (req, res) => {
  try {
    if (!z.guid().safeParse(req.params.id).success) {
      return res.status(400).json({ error: 'Invalid topic id' });
    }
    const parsed = opportunityActionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.message });
    }
    const { data: topic } = await supabaseAdmin
      .from('topics')
      .select('id, name, brand_id')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!topic) return res.status(404).json({ error: 'Topic not found' });
    await assertBrandAccess(topic.brand_id, req.user.id);

    const result = await sendTopicOpportunityToActionCenter(topic, {
      suggestionIds: parsed.data.suggestionIds,
      userId: req.user.id,
    });
    return res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    const status = error.status || 500;
    req.log.error({ err: error }, 'topic opportunity action error');
    return res.status(status).json({
      error: 'Failed to send to the Action Center',
      details: error.message,
    });
  }
});

export default router;
