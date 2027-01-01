import { z } from 'zod';
import { getSimulationSetup, startQuickSimulation } from '@/lib/actions/simulation';
import { contentUuid } from '@/lib/mcp/content-schemas';
import {
  getAnswerPathFor,
  getJourneyMapFor,
  getSimulationResultsFor,
  listSimulationsFor,
} from '@/lib/mcp/simulation';
import { COUNTRIES, COUNTRY, countryCode, SIMULATION_ABOUT } from '@/lib/mcp/simulation-tools';
import { regionLabel } from '@/lib/region';
import { simulationEnabled } from '@/lib/simulation/flag';
import { isClosed } from '@/lib/simulation/access';
import { isUsedUp } from '@/lib/simulation/allowance';
import { CLOSED_MESSAGE } from '@/lib/simulation/read-access';
import { askedStart } from '@/lib/simulation/start';
import { countriesOf } from '@/lib/simulation/unit';
import { costLinesFor } from '../card-locale';
import { FIXTURE_IDS, defineTool } from './define-tool';
import { PAGED, pageInput } from './list-paging';
import { listWords, promptTexts } from './targets';

/**
 * Chat's rows of the customer simulation: MCP's four reads, and a start that
 * always asks, with what it uses of the workspace's prompts on the card. The card
 * is the person's yes, so it needs no confirmation code. Offered, and listed
 * (tools.ts listedTools), only while the simulation is on.
 */

const brandId = contentUuid.describe('Brand id, from list_brands.');
const promptId = contentUuid.describe('The tracked prompt, from list_prompts.');
const country = countryCode.optional().describe(COUNTRY);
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
    inputSchema: z.object({ brand_id: brandId, prompt_id: promptId, country }),
    run: (ctx, input) =>
      getAnswerPathFor(ctx, {
        brandId: input.brand_id,
        promptId: input.prompt_id,
        country: input.country,
      }),
    fixture: { input: { brand_id: BRAND, prompt_id: ITEM } },
  }),
  defineTool({
    ...read,
    name: 'get_journey_map',
    description: SIMULATION_ABOUT.map,
    labelKey: 'journeyMap',
    mcpTool: 'get_journey_map',
    inputSchema: z.object({ brand_id: brandId, prompt_id: promptId, country }),
    run: (ctx, input) =>
      getJourneyMapFor(ctx, {
        brandId: input.brand_id,
        promptId: input.prompt_id,
        country: input.country,
      }),
    fixture: { input: { brand_id: BRAND, prompt_id: ITEM } },
  }),
];

export const SIMULATION_WRITES = [
  defineTool({
    name: 'run_simulation',
    class: 'write',
    area: 'simulation',
    description:
      "Simulate customers for tracked prompts of the brand: 100 invented customers read their AI answers. Each prompt uses one of the workspace's prompts to simulate in each country, however many AI platforms; one that gives no result isn't counted. It runs in the background: follow it with get_simulation_results. try_first means the workspace reads on its own AI key: one prompt has to run alone before more. Only prompts the person asked for.",
    defaultPolicy: 'ask',
    maxPolicy: 'ask',
    flags: { costCard: true },
    minRole: 'manager',
    // The prompts left are the API's check (limit).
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
      countries: z.array(countryCode).min(1).max(20).optional().describe(COUNTRIES),
    }),
    offerIn: async () => simulationEnabled(),
    run: async (_ctx, input) => {
      const read = await getSimulationSetup(input.brand_id);
      if (!read.ok)
        return isClosed(read.failure) ? { ...read, message: CLOSED_MESSAGE[read.failure] } : read;
      if (isUsedUp(read.setup.allowance))
        return { ok: false, failure: 'used_up', message: CLOSED_MESSAGE.used_up };
      const asked = askedStart(read.setup, input.prompt_ids, input.platforms, input.countries);
      // Nothing the card named is left out in silence.
      const notTracked = [
        ...asked.unknown,
        ...asked.untracked,
        ...asked.elsewhere,
        ...asked.noCountry,
      ];
      if (notTracked.length) return { ok: false, failure: 'invalid', notTracked };
      return startQuickSimulation(input.brand_id, asked.choice);
    },
    target: async (input, run) => {
      const [texts, setup, cost] = await Promise.all([
        promptTexts(input.brand_id, input.prompt_ids),
        getSimulationSetup(input.brand_id).catch(() => null),
        costLinesFor(run.locale),
      ]);
      const asked = setup?.ok
        ? askedStart(setup.setup, input.prompt_ids, input.platforms, input.countries).prompts
        : null;
      const count = asked?.length ?? new Set(input.prompt_ids).size;
      // Named once the brand has more than one, so the yes is to the right ones.
      const several = setup?.ok && new Set(setup.setup.prompts.map((p) => p.region)).size > 1;
      const places = several
        ? countriesOf(asked!).flatMap((region) => (region ? [regionLabel(region, run.locale)] : []))
        : (input.countries ?? []).map((code) => regionLabel(code, run.locale));
      const allowance = setup?.ok ? setup.setup.allowance : undefined;
      const uses =
        setup?.ok === false && isClosed(setup.failure)
          ? cost(setup.failure === 'free_ended' ? 'simulationEnded' : 'simulationClosed', {})
          : isUsedUp(allowance)
            ? cost('simulationUsedUp', {})
            : // Unread, the card still says it uses some: the API checks when it starts.
              allowance === undefined
              ? cost('simulationUnknown', { count })
              : allowance &&
                cost(count > allowance.left ? 'simulationOver' : 'simulation', {
                  count,
                  left: allowance.left,
                });
      // What it uses comes first: that is what the yes is to.
      return (
        [uses, listWords(texts), !setup?.ok || several ? places.join(', ') : '']
          .filter(Boolean)
          .join(' · ') || null
      );
    },
    fixture: { input: { brand_id: BRAND, prompt_ids: [ITEM] } },
  }),
];
