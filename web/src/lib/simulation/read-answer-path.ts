import type { SupabaseClient } from '@supabase/supabase-js';
import { readSiteRoles } from '@/lib/citations/site-roles';
import { normalizeDomain } from '@/lib/citations/classify';
import { competitorDomainRows } from '@/lib/competitor-merge';
import { brandSiteType } from '@/lib/content/draft-page-type';
import { outlineTerms } from '@/lib/fanout-words';
import {
  PATH_DAYS,
  QUESTIONS,
  answerPath,
  unplacedSites,
  type AnswerPath,
  type SitePage,
} from './answer-path';
import type { StoredAnswer } from './next-questions';
import type { ReadPage } from './page-facts';
import { pathSuggestions, type PathSuggestions, type SuggestionAsk } from './suggestions';
import { daysAgo, must, ofRegion, readNextQuestions, readStandings } from './read-next-questions';

/** Answers read: a month of every platform, several times a day. */
const ANSWERS = 1000;
/** The newest audits and the site's known pages, as Fan-outs and the site's list keep them. */
const AUDITS = 300;
const SITE_PAGES = 500;

/** What is known of the brand's own site: the same for every prompt. */
async function readSite(supabase: SupabaseClient, brandId: string) {
  const [brand, domains, rivals, pages, audits] = await Promise.all([
    supabase
      .from('brands')
      .select('site_type, industry, shopping_mode_enabled')
      .eq('id', brandId)
      .maybeSingle(),
    supabase.from('brand_domains').select('domain').eq('brand_id', brandId),
    competitorDomainRows(supabase, brandId),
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
  // The newest audit of each page.
  const audited = new Map<string, { url: string; terms: Set<string> }>();
  for (const row of must(audits) ?? []) {
    const url = row.final_url ?? row.url;
    const key = row.page_key ?? url;
    if (!audited.has(key)) audited.set(key, { url, terms: outlineTerms(row.page_outline) });
  }
  return {
    sitePages: (must(pages) ?? []) as SitePage[],
    audited: [...audited.values()].filter((p) => p.terms.size > 0),
    siteType: brandSiteType(must(brand)),
    brandDomains: (must(domains) ?? []).map((d) => normalizeDomain(d.domain)).filter(Boolean),
    competitorDomains: (must(rivals) ?? []).map((d) => normalizeDomain(d.domain)).filter(Boolean),
  };
}

/** A prompt's answers of the last PATH_DAYS in one country, the newest first. */
const answersOf = (
  supabase: SupabaseClient,
  brandId: string,
  promptId: string,
  region: string,
  most = ANSWERS,
) =>
  supabase
    .from('prompt_results')
    .select(
      'platform, mention_count, citation_count, competitor_mentions, citations, search_queries, follow_up_questions',
    )
    .eq('brand_id', brandId)
    .eq('prompt_id', promptId)
    .neq('platform', 'chatgpt-shopping')
    .or(ofRegion(region))
    .gte('created_at', daysAgo(PATH_DAYS))
    .order('created_at', { ascending: false })
    .order('id')
    .limit(most);

/**
 * What a brand can do about a prompt whose answers don't name it
 * (answer-path.ts), from what is stored; no model and no provider is called.
 * `client` is the person's, or one whose caller checked the brand: every read
 * is limited to it as well, and every answer to the one country. `platforms`
 * null: every platform with answers.
 * Null for a prompt that isn't the brand's.
 */
export async function readAnswerPath(
  supabase: SupabaseClient,
  brandId: string,
  promptId: string,
  {
    region,
    platforms,
    gone,
    read,
  }: { region: string; platforms: string[] | null; gone: string[]; read: ReadPage[] },
): Promise<AnswerPath | null> {
  const [found, site, answersRead] = await Promise.all([
    supabase
      .from('prompts')
      .select('id, text, topic_id, topics(name), prompt_sets!inner(brand_id)')
      .eq('id', promptId)
      .eq('prompt_sets.brand_id', brandId)
      .maybeSingle(),
    readSite(supabase, brandId),
    answersOf(supabase, brandId, promptId, region),
  ]);
  const prompt = must(found);
  if (!prompt) return null;
  const answers = must(answersRead) as unknown as StoredAnswer[];
  const all = [...new Set(answers.flatMap((a) => a.platform ?? []))];
  const topicId = prompt.topic_id as string | null;
  const topicName = (prompt.topics as unknown as { name: string } | null)?.name;

  const [inTopic, { questions, tracked }, roles] = await Promise.all([
    topicId
      ? supabase
          .from('prompts')
          .select('id, prompt_sets!inner(brand_id)', { count: 'exact', head: true })
          .eq('prompt_sets.brand_id', brandId)
          .eq('topic_id', topicId)
          .eq('is_active', true)
      : null,
    readNextQuestions(supabase, brandId, prompt, answers, QUESTIONS),
    readSiteRoles(unplacedSites(answers, site)),
  ]);
  if (inTopic?.error) throw new Error(`answer path: ${inTopic.error.message}`);
  const standings = await readStandings(
    supabase,
    brandId,
    [...tracked.values()].map((p) => p.id),
    region,
  );

  return answerPath({
    prompt: { id: prompt.id, text: prompt.text },
    region,
    topic:
      topicId && topicName ? { id: topicId, name: topicName, prompts: inTopic?.count ?? 0 } : null,
    answers,
    platforms: platforms ?? all,
    questions,
    tracked,
    standings,
    gone,
    read,
    ...site,
    roles,
  });
}

/** Prompts looked into for the suggestions, and answers of each. */
const AT_ONCE = 4;
const RECENT = 200;

/**
 * What the ways into the answers of several prompts come to (suggestions.ts):
 * articles to write and sites to be on. The site is read once for all of them.
 * As above, nothing is asked of a model, and a prompt that isn't the brand's
 * is left out.
 */
export async function readPathSuggestions(
  supabase: SupabaseClient,
  brandId: string,
  asks: SuggestionAsk[],
): Promise<PathSuggestions> {
  const ids = [...new Set(asks.map((a) => a.promptId))];
  const [found, site] = await Promise.all([
    supabase
      .from('prompts')
      .select('id, text, topic_id, topics(name), prompt_sets!inner(brand_id)')
      .in('id', ids)
      .eq('prompt_sets.brand_id', brandId),
    readSite(supabase, brandId),
  ]);
  const prompts = new Map((must(found) ?? []).map((p) => [p.id as string, p]));
  const own = asks.filter((a) => prompts.has(a.promptId));
  const read: { ask: SuggestionAsk; answers: StoredAnswer[] }[] = [];
  for (let at = 0; at < own.length; at += AT_ONCE) {
    read.push(
      ...(await Promise.all(
        own.slice(at, at + AT_ONCE).map(async (ask) => ({
          ask,
          answers: must(
            await answersOf(supabase, brandId, ask.promptId, ask.region, RECENT),
          ) as unknown as StoredAnswer[],
        })),
      )),
    );
  }
  const roles = await readSiteRoles(
    unplacedSites(
      read.flatMap((r) => r.answers),
      site,
    ),
  );
  return pathSuggestions(
    read.map(({ ask, answers }) => {
      const prompt = prompts.get(ask.promptId)!;
      const topic = (prompt.topics as unknown as { name: string } | null)?.name;
      return {
        key: ask.key,
        path: answerPath({
          prompt: { id: prompt.id, text: prompt.text },
          region: ask.region,
          topic: topic ? { id: prompt.topic_id, name: topic, prompts: 1 } : null,
          answers,
          platforms: ask.platforms,
          questions: [],
          tracked: new Map(),
          standings: [],
          gone: ask.gone,
          read: [],
          roles,
          ...site,
        }),
      };
    }),
  );
}
