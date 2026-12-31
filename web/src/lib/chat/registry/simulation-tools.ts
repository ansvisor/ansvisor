import { z } from 'zod';
import { getSimulationSetup, startQuickSimulation } from '@/lib/actions/simulation';
import { contentUuid } from '@/lib/mcp/content-schemas';
import {
  getAnswerPathFor,
  getJourneyMapFor,
  getSimulationResultsFor,
  listSimulationsFor,
} from '@/lib/mcp/simulation';
import { SIMULATION_ABOUT } from '@/lib/mcp/simulation-tools';
import { simulationEnabled } from '@/lib/simulation/flag';
import { askedStart } from '@/lib/simulation/start';
import { costLinesFor } from '../card-locale';
import { FIXTURE_IDS, defineTool } from './define-tool';
import { PAGED, pageInput } from './list-paging';
import { listWords, promptTexts } from './targets';

/**
 * Chat's rows of the customer simulation: MCP's four reads, and a start that
 * always asks, with what it uses of the month's prompts on the card. The card
 * is the person's yes, so it needs no confirmation code. Offered, and listed
 * (tools.ts listedTools), only while the simulation is on.
 */

const brandId = contentUuid.describe('Brand id, from list_brands.');
const promptId = contentUuid.describe('The tracked prompt, from list_prompts.');
const BRAND = FIXTURE_IDS.brand;
const ITEM = FIXTURE_IDS.item;
const read = {
  class: 'read',
  area: 'simulation',
  minRole: 'analyst',
  planGate: null,
  brandOf: { input: 'brand_id' },
  costClass: 'C1',
  route: '/dashboard/simulation',
  specRow: 'simulation',
  offerIn: async () => simulationEnabled(),
} as const;

export const SIMULATION_READS = [
  defineTool({
    ...read,
    name: 'get_simulation_results',
    description: SIMULATION_ABOUT.results + PAGED,
    labelKey: 'simulationResults',
    mcpTool: 'get_simulation_results',
    inputSchema: z.object({ brand_id: brandId, ...pageInput }),
    run: (ctx, { brand_id, ...page }) =>
      getSimulationResultsFor(ctx, { brandId: brand_id, ...page }),
    fixture: { input: { brand_id: BRAND } },
  }),
  defineTool({
    ...read,
    name: 'list_simulations',
    description: SIMULATION_ABOUT.list + PAGED,
    labelKey: 'simulatedPrompts',
    mcpTool: 'list_simulations',
    inputSchema: z.object({
      brand_id: brandId,
      search: z.string().trim().max(200).optional().describe('Words of the prompt.'),
      topic_id: contentUuid.optional().describe('One topic, from list_topics.'),
      ...pageInput,
    }),
    run: (ctx, { brand_id, topic_id, ...rest }) =>
      listSimulationsFor(ctx, { brandId: brand_id, topicId: topic_id, ...rest }),
    fixture: { input: { brand_id: BRAND } },
  }),
  defineTool({
    ...read,
    name: 'get_answer_path',
    description: SIMULATION_ABOUT.path,
    labelKey: 'wayIntoAnswers',
    mcpTool: 'get_answer_path',
    inputSchema: z.object({ brand_id: brandId, prompt_id: promptId }),
    run: (ctx, input) =>
      getAnswerPathFor(ctx, { brandId: input.brand_id, promptId: input.prompt_id }),
    fixture: { input: { brand_id: BRAND, prompt_id: ITEM } },
  }),
  defineTool({
    ...read,
    name: 'get_journey_map',
    description: SIMULATION_ABOUT.map,
    labelKey: 'journeyMap',
    mcpTool: 'get_journey_map',
    inputSchema: z.object({ brand_id: brandId, prompt_id: promptId }),
    run: (ctx, input) =>
      getJourneyMapFor(ctx, { brandId: input.brand_id, promptId: input.prompt_id }),
    fixture: { input: { brand_id: BRAND, prompt_id: ITEM } },
  }),
];

export const SIMULATION_WRITES = [
  defineTool({
    name: 'run_simulation',
    class: 'write',
    area: 'simulation',
    description:
      "Simulate customers for tracked prompts of the brand: 100 invented customers read their AI answers. Each prompt uses one of the workspace's prompts to simulate this month, however many AI platforms; one that gives no result isn't counted. It runs in the background: follow it with get_simulation_results. Only prompts the person asked for.",
    defaultPolicy: 'ask',
    maxPolicy: 'ask',
    flags: { costCard: true },
    minRole: 'manager',
    // The month's prompts are the API's check (limit).
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C3',
    labelKey: 'startSimulation',
    route: '/dashboard/simulation',
    mcpTool: 'run_simulation',
    specRow: 'simulation',
    batch: { field: 'prompt_ids' },
    inputSchema: z.object({
      brand_id: brandId,
      prompt_ids: z.array(contentUuid).min(1).max(50).describe('The prompts, from list_prompts.'),
      platforms: z
        .array(z.string().min(1).max(40))
        .max(30)
        .optional()
        .describe('AI platforms whose answers are read. The last ones picked by default.'),
    }),
    offerIn: async () => simulationEnabled(),
    run: async (_ctx, input) => {
      const read = await getSimulationSetup(input.brand_id);
      if (!read.ok) return read;
      const asked = askedStart(read.setup, input.prompt_ids, input.platforms);
      // Nothing the card named is left out in silence.
      if (asked.unknown.length || asked.untracked.length)
        return {
          ok: false,
          failure: 'invalid',
          notTracked: [...asked.unknown, ...asked.untracked],
        };
      return startQuickSimulation(input.brand_id, asked.choice);
    },
    target: async (input, run) => {
      const [texts, setup, cost] = await Promise.all([
        promptTexts(input.brand_id, input.prompt_ids),
        getSimulationSetup(input.brand_id).catch(() => null),
        costLinesFor(run.locale),
      ]);
      const count = new Set(input.prompt_ids).size;
      const allowance = setup?.ok ? setup.setup.allowance : undefined;
      const uses =
        // Unread, the card still says it uses some: the API checks when it starts.
        allowance === undefined
          ? cost('simulationUnknown', { count })
          : allowance &&
            cost(count > allowance.left ? 'simulationOver' : 'simulation', {
              count,
              left: allowance.left,
            });
      return [listWords(texts), uses].filter(Boolean).join(' · ') || null;
    },
    fixture: { input: { brand_id: BRAND, prompt_ids: [ITEM] } },
  }),
];
