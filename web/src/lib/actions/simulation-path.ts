'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { readSiteRoles } from '@/lib/citations/site-roles';
import { normalizeDomain } from '@/lib/citations/classify';
import { competitorDomainRows } from '@/lib/competitor-merge';
import { brandSiteType } from '@/lib/content/draft-page-type';
import { outlineTerms } from '@/lib/fanout-words';
import {
  PATH_DAYS,
  STANDING_DAYS,
  answerPath,
  nextQuestions,
  questionKey,
  unplacedSites,
  type AnswerPath,
  type PathAnswer,
  type SitePage,
} from '@/lib/simulation/answer-path';
import { simulationEnabled } from '@/lib/simulation/flag';

/** Answers read: a month of every platform, several times a day. */
const ANSWERS = 1000;
/** The newest audits and the site's known pages, as Fan-outs and the site's list keep them. */
const AUDITS = 300;
const SITE_PAGES = 500;

const ask = z.object({
  brandId: z.guid(),
  promptId: z.guid(),
  platforms: z.array(z.string().max(40)).max(30),
  gone: z.array(z.string().max(2048)).max(100),
});

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const must = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
  if (error) throw new Error(`answer path: ${error.message}`);
  return data;
};

/** How a question may be written as a tracked prompt. */
const spellings = (question: string) => {
  const bare = question.replace(/[\s?？.!]+$/u, '');
  return [question, bare, `${bare}?`];
};

/**
 * What a brand can do about a prompt whose answers don't name it
 * (lib/simulation/answer-path.ts). Reads what is stored, as the person under
 * row-level security; no model and no provider is called. Null for a prompt
 * that isn't the brand's.
 */
export async function getAnswerPath(
  brandId: string,
  promptId: string,
  { platforms, gone }: { platforms: string[]; gone: string[] },
): Promise<AnswerPath | null> {
  const parsed = ask.safeParse({ brandId, promptId, platforms, gone });
  if (!parsed.success || !simulationEnabled()) return null;
  // site_pages and an audit's outline aren't in the generated types.
  const supabase = (await createClient()) as unknown as SupabaseClient;

  const [found, brand, domains, rivals, answersRead, pagesRead, auditsRead] = await Promise.all([
    supabase
      .from('prompts')
      .select('id, text, topic_id, topics(name), prompt_sets!inner(brand_id)')
      .eq('id', promptId)
      .eq('prompt_sets.brand_id', brandId)
      .maybeSingle(),
    supabase
      .from('brands')
      .select('site_type, industry, shopping_mode_enabled')
      .eq('id', brandId)
      .maybeSingle(),
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    competitorDomainRows(supabase, brandId),
    supabase
      .from('prompt_results')
      .select(
        'platform, mention_count, citation_count, competitor_mentions, citations, search_queries, follow_up_questions',
      )
      .eq('brand_id', brandId)
      .eq('prompt_id', promptId)
      .neq('platform', 'chatgpt-shopping')
      .gte('created_at', daysAgo(PATH_DAYS))
      .order('created_at', { ascending: false })
      .order('id')
      .limit(ANSWERS),
    supabase
      .from('site_pages')
      .select('url, title, h1, fetch_status')
      .eq('brand_id', brandId)
      .order('ai_citations', { ascending: false })
      .order('url')
      .limit(SITE_PAGES),
    supabase
      .from('site_audits')
      .select('url, final_url, page_key, page_outline')
      .eq('brand_id', brandId)
      .eq('status', 'completed')
      .not('page_outline', 'is', null)
      .order('created_at', { ascending: false })
      .limit(AUDITS),
  ]);
  const prompt = must(found);
  if (!prompt) return null;
  const answers = must(answersRead) as unknown as PathAnswer[];
  const topicId = prompt.topic_id as string | null;
  const topicName = (prompt.topics as unknown as { name: string } | null)?.name;
  const questions = nextQuestions(answers, prompt.text);
  const own = {
    brandDomains: (must(domains) ?? []).map((d) => normalizeDomain(d.domain)).filter(Boolean),
    competitorDomains: (must(rivals) ?? []).map((d) => normalizeDomain(d.domain)).filter(Boolean),
  };

  const [inTopic, trackedRead, roles] = await Promise.all([
    topicId
      ? supabase
          .from('prompts')
          .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
          .eq('prompt_sets.brand_id', brandId)
          .eq('topic_id', topicId)
          .eq('is_active', true)
      : null,
    questions.length
      ? supabase
          .from('prompts')
          .select('id, text, prompt_sets!inner(brand_id)')
          .eq('prompt_sets.brand_id', brandId)
          .in('text', questions.flatMap(spellings))
      : null,
    readSiteRoles(unplacedSites(answers, own)),
  ]);
  if (inTopic?.error) throw new Error(`answer path: ${inTopic.error.message}`);
  const asked = new Set(questions.map(questionKey));
  const tracked = ((trackedRead && must(trackedRead)) ?? []).filter((p) =>
    asked.has(questionKey(p.text)),
  );
  const standings = tracked.length
    ? must(
        await supabase
          .from('prompt_results')
          .select('prompt_id, platform, mention_count, citation_count, competitor_mentions')
          .eq('brand_id', brandId)
          .in(
            'prompt_id',
            tracked.map((p) => p.id),
          )
          .neq('platform', 'chatgpt-shopping')
          .gte('created_at', daysAgo(STANDING_DAYS))
          .order('created_at', { ascending: false })
          .order('id')
          .limit(ANSWERS),
      )
    : [];

  // The newest audit of each page.
  const audited = new Map<string, { url: string; terms: Set<string> }>();
  for (const row of must(auditsRead) ?? []) {
    const url = row.final_url ?? row.url;
    const key = row.page_key ?? url;
    if (!audited.has(key)) audited.set(key, { url, terms: outlineTerms(row.page_outline) });
  }

  return answerPath({
    prompt: { id: prompt.id, text: prompt.text },
    topic:
      topicId && topicName ? { id: topicId, name: topicName, prompts: inTopic?.count ?? 0 } : null,
    answers,
    platforms,
    tracked,
    standings: standings as unknown as PathAnswer[],
    sitePages: (must(pagesRead) ?? []) as SitePage[],
    audited: [...audited.values()].filter((p) => p.terms.size > 0),
    gone,
    siteType: brandSiteType(must(brand)),
    ...own,
    roles,
  });
}
