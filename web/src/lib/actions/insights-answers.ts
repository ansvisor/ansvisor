'use server';

import { dbClient } from '@/lib/supabase/scoped';
import { comparisonWindows, windowBounds } from '@/lib/insights-windows';
import { parseAnswerForm } from '@/lib/answer-forms';
import { OTHER_LANGUAGE } from '@/lib/answer-language';
import { parseAnswerPlace } from '@/lib/answer-place';
import { parseFunnelStage, stageIntents } from '@/lib/funnel-stages';
import type { BreakdownFilters, BreakdownMetric } from '@/lib/insights-breakdown';
import {
  afterCursorFilter,
  answersCreatedAtBounds,
  answersUtcDays,
  chunkIds,
  emptyAnswersPage,
  encodeAnswersCursor,
  mapAnswerRow,
  parseAnswersCursor,
  mentionedOnly,
  newestFirst,
  ANSWERS_PAGE_SIZE,
  type AnswerNaming,
  type AnswerRow,
  type InsightsAnswersPage,
} from '@/lib/insights-answers';

/**
 * The answers behind an Insights card (the breakdown panel's Answers tab):
 * the prompt_results of the card's window and filters — model, region,
 * topic, funnel stage, the days or date range — newest first, 25 a page. No total: an
 * exact count over a big brand's topic and All time walked every answer of
 * the topic's prompts and ran past the statement timeout. A page reads 26
 * rows to know whether there's another, and the next page starts after the
 * last answer shown (`cursor`, keyset on created_at and id), never with an
 * OFFSET.
 * The same answers insights_breakdown_groups (00129) groups for the panel:
 * chatgpt-shopping stays out (#155).
 *
 * A read on the caller's own client, as getInsightsBreakdown: RLS scopes the
 * brand and its answers to the caller's organization, and a brand the caller
 * can't see reads as no answers.
 *
 * A funnel stage is its prompts, from insights_prompt_filter (00592), which
 * answers only for a brand the caller can access. They are asked for a few
 * hundred at a time, as every id goes into the URL, and the pages merged.
 *
 * One answer a day (00609): an answer a later one to the same prompt, engine,
 * model and location replaced on its UTC day is left out, as the counts
 * leave it out. A page may then show fewer than 25; the next page still
 * starts after the last answer read.
 */
export async function getInsightsAnswers(
  brandId: string,
  metric: BreakdownMetric,
  filters?: BreakdownFilters,
  cursor?: string | null,
  naming?: AnswerNaming,
): Promise<InsightsAnswersPage> {
  const place = parseAnswerPlace(naming?.place);
  const form = parseAnswerForm(naming?.form);
  const otherLanguage = naming?.language === OTHER_LANGUAGE;
  const after = parseAnswersCursor(cursor);
  const supabase = await dbClient();

  const { data: brand, error: brandError } = await supabase
    .from('brands')
    .select('id, name, brand_domains(domain)')
    .eq('id', brandId)
    .maybeSingle();
  if (brandError) throw new Error(brandError.message);
  if (!brand) return emptyAnswersPage();
  const b = brand as { name: string; brand_domains?: { domain?: string | null }[] | null };
  const terms = [b.name, ...(b.brand_domains ?? []).map((d) => d.domain ?? '')].filter(Boolean);

  const topicId = filters?.topicId || undefined;
  const stage = parseFunnelStage(filters?.stage);
  let stagePrompts: string[] | null = null;
  if (stage) {
    const { data: ids, error: idsError } = await supabase.rpc('insights_prompt_filter', {
      p_brand_id: brandId,
      p_topic_id: topicId,
      p_intents: stageIntents(stage),
    });
    if (idsError) throw new Error(idsError.message);
    stagePrompts = (ids ?? []) as string[];
    if (stagePrompts.length === 0) return emptyAnswersPage();
  }

  // Few answers come in another language: their prompts, from the rollups, find
  // them without walking every answer of the window.
  if (otherLanguage) {
    const cur = comparisonWindows(filters).cur;
    const win = windowBounds(cur);
    const { data: ids, error: idsError } = await supabase.rpc('mentions_language_prompts', {
      p_brand_id: brandId,
      p_date_from: win.from || undefined,
      // A day's own end: the last day's answers are read by time.
      p_date_to: (win.to && cur.kind === 'days' ? `${win.to}T23:59:59.999Z` : win.to) || undefined,
      p_search: naming?.search || undefined,
    });
    if (idsError) throw new Error(idsError.message);
    const marked = new Set((ids ?? []) as string[]);
    stagePrompts = stagePrompts ? stagePrompts.filter((id) => marked.has(id)) : [...marked];
    if (stagePrompts.length === 0) return emptyAnswersPage();
  }

  const pageOf = async (promptIds: string[] | null): Promise<AnswerRow[]> => {
    let query = supabase
      .from('prompt_results')
      .select(
        `id, prompt_id, platform, model_used, region, created_at, response, citations, mention_count, mention_position, mention_place, mention_forms, answer_language, language_mismatch, citation_count, ${
          topicId ? 'prompts!inner(text, topic_id)' : 'prompts(text)'
        }`,
      )
      .eq('brand_id', brandId)
      .neq('platform', 'chatgpt-shopping');

    const models = (filters?.model ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (models.length === 1) query = query.eq('model_used', models[0]);
    else if (models.length > 1) query = query.in('model_used', models);
    if (filters?.region) query = query.eq('region', filters.region);
    if (topicId) query = query.eq('prompts.topic_id', topicId);
    if (promptIds) query = query.in('prompt_id', promptIds);
    // A place or a form is only an answer's that names you: with it, the mentions' own index is read.
    if (mentionedOnly(metric) || place || form) query = query.gt('mention_count', 0);
    if (place) query = query.eq('mention_place', place);
    if (form) query = query.contains('mention_forms', [form]);
    if (otherLanguage) query = query.eq('language_mismatch', true);
    if (naming?.platform) query = query.eq('platform', String(naming.platform));

    const bounds = answersCreatedAtBounds(comparisonWindows(filters).cur);
    if (bounds.gte) query = query.gte('created_at', bounds.gte);
    if (bounds.lt) query = query.lt('created_at', bounds.lt);
    if (bounds.lte) query = query.lte('created_at', bounds.lte);
    if (after) query = query.or(afterCursorFilter(after));

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(ANSWERS_PAGE_SIZE + 1);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as AnswerRow[];
  };

  // A stage read in parts: the merged page's answers are each among their own
  // part's newest, so each part's first page is enough.
  const read = stagePrompts
    ? (await Promise.all(chunkIds(stagePrompts).map(pageOf)))
        .flat()
        .sort(newestFirst)
        .slice(0, ANSWERS_PAGE_SIZE + 1)
    : await pageOf(null);
  const rows = read.slice(0, ANSWERS_PAGE_SIZE);
  const last = rows[rows.length - 1];
  const days = answersUtcDays(rows);
  let replaced = new Set<string>();
  if (days) {
    const { data: ids, error: replacedError } = await supabase.rpc('prompt_results_superseded', {
      p_brand_id: brandId,
      p_day_from: days.from,
      p_day_to: days.to,
    });
    if (replacedError) throw new Error(replacedError.message);
    replaced = new Set((ids ?? []) as string[]);
  }
  return {
    answers: rows.filter((row) => !replaced.has(row.id)).map((row) => mapAnswerRow(row, terms)),
    nextCursor: read.length > ANSWERS_PAGE_SIZE && last ? encodeAnswersCursor(last) : null,
    pageSize: ANSWERS_PAGE_SIZE,
  };
}
