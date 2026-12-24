import { z } from 'zod';
import { addTopicPrompts, pauseBrandPrompts } from '@/lib/actions/prompt';
import { contentUuid } from '@/lib/mcp/content-schemas';
import { FIXTURE_IDS, defineTool } from './define-tool';
import { listWords, promptTexts, topicName } from './targets';

/**
 * Chat's prompt WRITE rows (CHAT-20 §9 rows 20, 22): tracking new prompts
 * in one of the brand's topics, and pausing prompts. Each calls the server
 * action the Prompts page's own code path runs, as the signed-in member,
 * with its read-only workspace check and its plan check on prompt locations.
 * Adding and pausing prompts stay with Admins and Managers (the role model
 * of 2026-10-29; MCP #1762).
 */

const BRAND = FIXTURE_IDS.brand;
const ITEM = FIXTURE_IDS.item;

export const PROMPT_TOOLS = [
  defineTool({
    name: 'add_prompts',
    class: 'write',
    area: 'prompts',
    description:
      "Track new prompts in one of the brand's topics (its id from list_topics; a topic the brand doesn't have is added first, with add_topic). Up to 20 texts, each as a person would ask an AI engine. Before calling, tell the person which platforms they'll be tracked on (every one the plan includes, unless they drop some) and pass their pick in `platforms`; left out, every platform the plan includes. Tracked at the brand's location; a prompt it already tracks is skipped (partial). When the plan's prompt locations run out, the rest are saved as waiting (the plan is full): listed in `waiting`, not in `added`, not tracked, and they don't start by themselves. Say how many were added and how many are waiting; the person makes room in Tracked Prompts or upgrades.",
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    // The plan's prompt locations are the action's check (a quota, not a gate).
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C1',
    labelKey: 'trackPrompts',
    route: '/dashboard/prompts',
    mcpTool: 'add_prompts',
    specRow: '20',
    // At most 50 a run (§9), counted by prompt (run-limits.ts).
    batch: { field: 'prompts' },
    inputSchema: z.object({
      brand_id: contentUuid.describe('Brand id, from list_brands.'),
      topic_id: contentUuid.describe("The topic's id, from list_topics."),
      prompts: z
        .array(z.string().trim().min(1).max(500))
        .min(1)
        .max(20)
        .describe('The prompts to track, in the words a person would use.'),
      platforms: z
        .array(z.string().trim().min(1).max(40))
        .min(1)
        .max(20)
        .optional()
        .describe(
          'Platform ids to track them on, as the person picked them (e.g. chatgpt-web, gemini-web). Leave out for every platform the plan includes.',
        ),
    }),
    run: (_ctx, input) =>
      input.platforms
        ? addTopicPrompts(input.brand_id, input.topic_id, input.prompts, {
            platforms: input.platforms,
          })
        : addTopicPrompts(input.brand_id, input.topic_id, input.prompts),
    target: async (input) => {
      const topic = await topicName(input.topic_id, input.brand_id);
      return (
        [topic, listWords(input.prompts), input.platforms ? listWords(input.platforms) : null]
          .filter(Boolean)
          .join(' · ') || null
      );
    },
    fixture: {
      input: { brand_id: BRAND, topic_id: ITEM, prompts: ['best crm for small teams'] },
    },
  }),
  defineTool({
    name: 'pause_prompts',
    class: 'write',
    area: 'prompts',
    description:
      "Pause some of the brand's tracked prompts (ids from list_prompts): they stop being tracked and free their locations on the plan, and keep their history. Only when the person asked for these prompts to stop.",
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C1',
    labelKey: 'pauseTracking',
    route: '/dashboard/prompts',
    mcpTool: 'pause_prompts',
    specRow: '22',
    // More than 5 at once shows a card in every mode (§9 row 22: "> 5 prompts: Ask").
    batch: { field: 'prompt_ids', askAbove: 5 },
    inputSchema: z.object({
      brand_id: contentUuid.describe('Brand id, from list_brands.'),
      prompt_ids: z.array(contentUuid).min(1).max(50).describe('The prompts, from list_prompts.'),
    }),
    run: (_ctx, input) => pauseBrandPrompts(input.brand_id, input.prompt_ids),
    target: async (input) => listWords(await promptTexts(input.brand_id, input.prompt_ids)),
    fixture: { input: { brand_id: BRAND, prompt_ids: [ITEM] } },
  }),
];
