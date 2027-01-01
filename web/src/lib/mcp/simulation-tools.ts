import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { McpAuthContext } from '@/lib/mcp-auth';
import { simulationEnabled } from '@/lib/simulation/flag';
import { contentUuid } from './content-schemas';
import { PAGE_ROWS } from './list-page';
import {
  getAnswerPathFor,
  getJourneyMapFor,
  getSimulationResultsFor,
  listSimulationsFor,
  runSimulationFor,
} from './simulation';

/**
 * The customer simulation's tools (server.ts registers them): four reads and
 * a start in two steps. On no list while SIMULATION_ENABLED is off.
 */

const brand_id = contentUuid.describe('Brand UUID, from list_brands.');
const prompt_id = contentUuid.describe('Prompt UUID, from list_prompts.');
/** One of a prompt's countries, for a read of its answers. */
export const COUNTRY =
  "The country, as list_prompts gives it (TR, US-CA). The brand's main country by default, or the prompt's first; the answer says which.";
export const COUNTRIES =
  "The countries to run, as list_prompts gives them (TR, US-CA), of those each prompt is tracked in. Each prompt's main country alone by default; each one more uses as many prompts again. Ask the person which when a prompt has several.";
export const countryCode = z.string().trim().min(2).max(20);
const country = countryCode.optional().describe(COUNTRY);
const page = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(PAGE_ROWS)
    .optional()
    .describe(`How many prompts, ${PAGE_ROWS} by default.`),
  offset: z.number().int().min(0).optional().describe("The last page's next_offset."),
};
export const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
});
export const found = (value: unknown, what: string) =>
  value ? json(value) : { content: [{ type: 'text' as const, text: what }], isError: true };

export const SIMULATION_ABOUT = {
  results:
    "The brand's customer simulation: how far the latest run is, and the latest finished run's results. Invented customers (agents) read the real AI answers to the brand's tracked prompts, and fixed rules decide whom they pick. Per prompt and AI platform, and per country where there is more than one (never average two countries): percent (`measures` says of what: it differs by stage, so never compare or average stages), the range it is likely in, the strongest competitor and the main reason agents didn't pick the brand. `basis` says whether anything shows people really ask the prompt (its source, its Google demand) or it is a guess: weigh results with a basis first, and never state how often a prompt is asked. Not a sales forecast.",
  list: 'Every prompt of the brand that was ever simulated, once for each country, with its latest results, when and how many times. `basis` is as in get_simulation_results. Filter by words of the prompt or by topic. For the latest run alone use get_simulation_results.',
  path: "What a brand can do about a prompt whose AI answers don't name it: the questions people ask next, what AI searched and whether the brand's pages carry it, the sites AI cites, and the suggested next step (`move`). Of one country's answers. From stored data only.",
  map: 'The journey map of a tracked prompt: the questions people ask after it in three steps (learn, compare, choose), how often AI answers name the brand and which competitor in each, simulated results where there are any, and the step furthest behind. Of one country. From stored data only.',
};

export function registerSimulationTools(server: McpServer, auth: McpAuthContext) {
  if (!simulationEnabled()) return;

  server.registerTool(
    'get_simulation_results',
    {
      title: 'Customer simulation results',
      description: `${SIMULATION_ABOUT.results} This is a read: no prompt of the month is used. Also the way to follow a run after run_simulation: while latest_run.status is "waiting" or "running" the results are still those of the run before.`,
      inputSchema: { brand_id, ...page },
      annotations: READ,
    },
    async ({ brand_id: brandId, ...rest }) =>
      found(await getSimulationResultsFor(auth, { brandId, ...rest }), 'Brand not found'),
  );

  server.registerTool(
    'list_simulations',
    {
      title: 'Simulated prompts',
      description: `${SIMULATION_ABOUT.list} This is a read: no prompt of the month is used.`,
      inputSchema: {
        brand_id,
        search: z.string().trim().max(200).optional().describe('Words of the prompt.'),
        topic_id: contentUuid.optional().describe('Topic UUID, from list_topics.'),
        ...page,
      },
      annotations: READ,
    },
    async ({ brand_id: brandId, topic_id: topicId, ...rest }) =>
      found(await listSimulationsFor(auth, { brandId, topicId, ...rest }), 'Brand not found'),
  );

  server.registerTool(
    'get_answer_path',
    {
      title: 'The way into the answers',
      description: SIMULATION_ABOUT.path,
      inputSchema: { brand_id, prompt_id, country },
      annotations: READ,
    },
    async (args) =>
      found(
        await getAnswerPathFor(auth, {
          brandId: args.brand_id,
          promptId: args.prompt_id,
          country: args.country,
        }),
        'Prompt not found',
      ),
  );

  server.registerTool(
    'get_journey_map',
    {
      title: 'Journey map',
      description: SIMULATION_ABOUT.map,
      inputSchema: { brand_id, prompt_id, country },
      annotations: READ,
    },
    async (args) =>
      found(
        await getJourneyMapFor(auth, {
          brandId: args.brand_id,
          promptId: args.prompt_id,
          country: args.country,
        }),
        'Prompt not found',
      ),
  );

  server.registerTool(
    'run_simulation',
    {
      title: 'Run a customer simulation',
      description:
        "Simulate customers for tracked prompts, in two calls. WARNING: it uses the workspace's prompts to simulate, one for each prompt in each country, however many AI platforms. The first call, without confirmation_code, starts nothing: it returns what it would use, what is left and a confirmation_code for exactly this list. Show the person both numbers, the prompts and their countries, and ask. Only after they say yes, call it again with the same prompt_ids, countries and platforms and that code; a changed list needs a new code. Never send a code the person hasn't said yes to. Then follow it with get_simulation_results. Only when the user asked for a simulation, never as part of exploring. Admins and managers only.",
      inputSchema: {
        brand_id,
        prompt_ids: z
          .array(contentUuid)
          .min(1)
          .max(50)
          .describe('The active tracked prompts to simulate, from list_prompts.'),
        platforms: z
          .array(z.string().min(1).max(40))
          .max(30)
          .optional()
          .describe(
            'AI platforms whose answers are read, as list_prompts names them. The last ones picked by default.',
          ),
        countries: z.array(countryCode).min(1).max(20).optional().describe(COUNTRIES),
        confirmation_code: z
          .string()
          .max(100)
          .optional()
          .describe('From the first call, once the person said yes.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) =>
      found(
        await runSimulationFor(auth, {
          brandId: args.brand_id,
          promptIds: args.prompt_ids,
          platforms: args.platforms,
          countries: args.countries,
          code: args.confirmation_code,
        }),
        'Brand not found',
      ),
  );
}
