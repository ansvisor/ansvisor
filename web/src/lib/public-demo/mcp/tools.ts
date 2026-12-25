import { z } from 'zod';
import { ACTION_CODES_MAX } from '@/lib/action-center/action-codes';
import { LOOKUP_MAX, SEARCH_MAX_CHARS } from '@/lib/mcp/lookup';
import {
  getAction,
  getCompetitorComparison,
  getPromptPerformance,
  getVisibilitySummary,
  getVisibilityTrend,
  listActions,
  listBrands,
  listCitations,
  listCompetitors,
  listPrompts,
  listTopics,
  type DemoAnswer,
} from './answers';

/**
 * The demo MCP server's tools (#3840): reads of the sample brand, with the
 * names, titles and inputs of the signed-in server's (lib/mcp/server.ts), so
 * what a person learns here carries over. server.test.ts compares the two and
 * holds the full list: a tool added here fails it until it is allowed there.
 * Every text input has a length limit.
 */

interface DemoTool {
  title: string;
  description: string;
  input: z.ZodObject;
  run: (args: never) => DemoAnswer<unknown>;
}

const tool = <S extends z.ZodRawShape>(
  title: string,
  description: string,
  shape: S,
  run: (args: z.output<z.ZodObject<S>>) => DemoAnswer<unknown>,
): DemoTool => ({ title, description, input: z.object(shape), run });

const uuid = z
  .string()
  .max(36)
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    'Invalid UUID format',
  );
const short = z.string().max(200);
const cap = (max: number) => z.number().int().min(1).max(max).optional();

const brand_id = uuid.describe('Brand UUID, from list_brands.');
const dates = {
  date_from: short
    .optional()
    .describe(
      'First day, YYYY-MM-DD or an ISO timestamp. The sample has the last 1, 7 and 30 days up to today; the nearest is read.',
    ),
  date_to: short
    .optional()
    .describe('Last day, YYYY-MM-DD or an ISO timestamp: today, or leave out.'),
};
const notInSample = {
  model: short.optional().describe('Not available for the sample brand: leave out.'),
  region: short.optional().describe('Not available for the sample brand: leave out.'),
};
const topicNotInSample = uuid.optional().describe('Not available for the sample brand: leave out.');
const type = z
  .string()
  .trim()
  .max(60)
  .optional()
  .describe('Only competitors of this type. The sample\'s have none: leave out, or "none".');
const ids = (what: string) => z.array(uuid).min(1).max(LOOKUP_MAX).optional().describe(what);

const SCORE = 'The headline metric is the AI Visibility Score (0-100): quote it without a % sign.';

export const DEMO_TOOLS: Readonly<Record<string, DemoTool>> = {
  list_brands: tool(
    'Brands',
    'List the brands: here, one made-up sample brand (is_demo true). Call this first to get its id for the other tools.',
    {},
    listBrands,
  ),
  get_visibility_summary: tool(
    'Visibility summary',
    `The sample brand's visibility over a period, with its strongest competitors. ${SCORE} It is totals.aiVisibilityScore. Use for "how is my brand doing?".`,
    { brand_id, ...dates, ...notInSample },
    getVisibilitySummary,
  ),
  get_visibility_trend: tool(
    'Visibility trend',
    `The sample brand's visibility over time, by day or week, beside its competitors' average. ${SCORE} It is ai_visibility_score.`,
    {
      brand_id,
      ...dates,
      granularity: z.enum(['day', 'week']).optional().describe('"day" (default) or "week".'),
      ...notInSample,
      topic_id: topicNotInSample,
    },
    getVisibilityTrend,
  ),
  list_topics: tool(
    'Topics',
    "List the sample brand's topics, each with its number of prompts.",
    { brand_id },
    listTopics,
  ),
  list_prompts: tool(
    'Tracked prompts',
    'List the prompts tracked for the sample brand: the questions asked to AI assistants every day. With `search` or `ids`, look up the ones named: { note, prompts, not_found }.',
    {
      brand_id,
      topic_id: uuid.optional().describe('Only one topic, from list_topics.'),
      is_active: z.boolean().optional().describe('true: only active prompts; false: only paused.'),
      limit: cap(500).describe('Row cap (default 100).'),
      search: z
        .string()
        .trim()
        .max(SEARCH_MAX_CHARS)
        .optional()
        .describe('Prompts whose text holds every one of these words, in any order and case.'),
      ids: ids('Prompts by their ids.'),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('With `search`: where its next page starts, from next_offset.'),
    },
    listPrompts,
  ),
  get_prompt_performance: tool(
    'Prompt performance',
    `Each prompt's results over a period: how often AI answers name and cite the sample brand. ${SCORE} It is ai_visibility_score. Use for "which prompts do best, or worst?".`,
    {
      brand_id,
      ...dates,
      topic_id: uuid.optional().describe('Only one topic, from list_topics.'),
      sort_by: z
        .enum(['visibility', 'mentions', 'citations', 'appearances'])
        .optional()
        .describe('Default "visibility".'),
      order: z.enum(['desc', 'asc']).optional().describe('Default "desc".'),
      limit: cap(100).describe('Row cap (default 10).'),
      ...notInSample,
      prompt_ids: ids('Only these prompts, by id from list_prompts.'),
    },
    getPromptPerformance,
  ),
  list_competitors: tool(
    'Competitors',
    "List the sample brand's competitors: id, name and domain. Not a ranking: get_competitor_comparison is.",
    { brand_id, type },
    listCompetitors,
  ),
  get_competitor_comparison: tool(
    'Competitor comparison',
    `The sample brand beside its competitors over a period, with share of voice. ${SCORE} It is ai_visibility_score. Use for "how do I compare to my competitors?".`,
    { brand_id, ...dates, ...notInSample, topic_id: topicNotInSample, type },
    getCompetitorComparison,
  ),
  list_citations: tool(
    'Citations',
    'The sites and pages AI answers cite, by source type. Use for "which sources does AI cite?". With `domains` or `urls`, look up the ones named.',
    {
      brand_id,
      ...dates,
      ...notInSample,
      topic_id: topicNotInSample,
      limit: cap(200).describe('Row cap on top_domains and top_urls (default 50).'),
      source_filter: z
        .enum(['all', 'owned', 'competitor', 'external'])
        .optional()
        .describe(
          '"owned": the brand\'s own site; "competitor": competitors\' sites; "external": the rest; "all" (default).',
        ),
      domains: z
        .array(z.string().trim().min(1).max(253))
        .min(1)
        .max(LOOKUP_MAX)
        .optional()
        .describe('Cited domains to look up, such as "example.com".'),
      urls: z
        .array(z.string().trim().min(1).max(500))
        .min(1)
        .max(LOOKUP_MAX)
        .optional()
        .describe('Cited pages to look up, by address.'),
    },
    listCitations,
  ),
  list_actions: tool(
    'Action Center actions',
    'What Ansvisor suggests doing about the sample brand\'s AI visibility, highest priority first. Use for "what should we do next?". With `codes` ("AC-03"), look up the ones named, with their titles.',
    {
      brand_id,
      status: z
        .enum(['new', 'in_progress', 'on_hold', 'completed', 'dismissed'])
        .optional()
        .describe('Filter by status.'),
      category: z
        .enum(['growth', 'protect', 'recover', 'fix', 'compete'])
        .optional()
        .describe('Filter by category.'),
      limit: cap(200).describe('Row cap (default 50).'),
      sort: z.enum(['updated', 'priority']).optional().describe('Default "priority".'),
      codes: z
        .array(z.string().trim().min(1).max(40))
        .min(1)
        .max(ACTION_CODES_MAX)
        .optional()
        .describe('Actions by their codes, such as "AC-03", in any status.'),
    },
    listActions,
  ),
  get_action: tool(
    'Action',
    "One of the sample brand's actions: its priority, progress and what it is about (payload).",
    {
      action_id: uuid.describe('Action UUID, from list_actions.'),
      format: z
        .enum(['json', 'markdown', 'csv'])
        .optional()
        .describe('The sample has "json" (default) only.'),
    },
    getAction,
  ),
};
