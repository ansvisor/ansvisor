import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { McpAuthContext } from '@/lib/mcp-auth';
import type { TryKey } from '@/lib/simulation/agent-results';
import { GOALS, MAX_TASK, type AgentTask } from '@/lib/simulation/agents';
import { simulationAgentsEnabled } from '@/lib/simulation/flag';
import { contentUuid } from './content-schemas';
import { getAgentResultsFor, getAgentTaskFor, runAgentsFor } from './simulation-agents';
import { READ, found } from './simulation-tools';

/**
 * The tools of the simulation's AI agents (server.ts registers them): two
 * reads and a start in two steps. On no list unless SIMULATION_ENABLED and
 * SIMULATION_AGENTS_ENABLED are both on.
 */

const CHANGES = [
  'found',
  'open',
  'name',
  'fits',
  'price',
  'speed',
  'place',
  'features',
  'rating',
  'returns',
  'short',
  'steps',
  'expert',
  'visual',
  'budget',
] as const satisfies readonly TryKey[];

export const changesInput = z
  .array(z.enum(CHANGES))
  .max(CHANGES.length)
  .optional()
  .describe(
    "Try these of the task's `suggestions` (their `change`) as if they were done: the same tries again. `budget` only where `price_over_budget` is there: as if the price were the budget. That is a try: never advise a lower price. Nothing is searched or used.",
  );

/** One task of a start, for MCP and Chat alike. */
export const taskInput = z.object({
  prompt_id: contentUuid
    .optional()
    .describe('The active tracked prompt it comes from, from list_prompts; none for a new one.'),
  kind: z
    .enum(['choose', 'inform'])
    .describe(
      '`choose`: it ends in a company chosen. `inform`: a question, it ends in an answer and its sources.',
    ),
  text: z
    .string()
    .trim()
    .min(1)
    .max(MAX_TASK)
    .describe(
      "The task in the prompt's language, as a person would give it to an assistant: “Find waterproof winter boots and order them.” An `inform` one stays the question. Never name the brand in it.",
    ),
  goal: z
    .enum(GOALS)
    .optional()
    .describe('For `choose`: how far it goes. The last step is only named, never made.'),
  budget: z
    .number()
    .positive()
    .max(1e9)
    .optional()
    .describe("The most to pay, in the country's currency. Only one the person gave."),
  days: z.number().int().min(0).max(365).optional().describe('Within how many days.'),
  place: z.string().trim().max(80).optional().describe('The city or area it has to be in.'),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional()
    .describe("Where it searches: a country of the brand. The brand's main one by default."),
});

export const asTasks = (tasks: z.infer<typeof taskInput>[]): AgentTask[] =>
  tasks.map(({ prompt_id, kind, text, country, ...conditions }) => ({
    promptId: prompt_id ?? null,
    kind,
    text,
    ...(country && { country }),
    // A question has no conditions.
    ...(kind === 'choose' && conditions),
  }));

export const AGENTS_TOOLS_ABOUT = {
  results:
    "The AI agents' side of the customer simulation: how far the latest run is, and the tasks of the latest finished one (or of run_id). Test agents research each task on the real web and choose in 100 tries: in how many they chose the brand, and who else was chosen the most. `basis` says whether anything shows people really ask the prompt behind a task (its source, its Google demand) or it is a guess: weigh those with a basis first, and never state how often a prompt is asked. Not a forecast. For one task in full use get_ai_agent_task.",
  task: 'One task of the AI agents in full: whom its 100 tries chose, at which step the brand was lost (search, page, conditions, choice), which agents chose it, what the pages say, and what to change, the most effect first. With `changes` also what those would do: an estimate, never a promise. Suggest adding only what is true of the brand.',
};

export function registerSimulationAgentTools(server: McpServer, auth: McpAuthContext) {
  if (!simulationAgentsEnabled()) return;
  const brand_id = contentUuid.describe('Brand UUID, from list_brands.');

  server.registerTool(
    'get_ai_agent_results',
    {
      title: 'AI agents’ results',
      description: `${AGENTS_TOOLS_ABOUT.results} This is a read: nothing of the month is used. Also the way to follow a run after run_ai_agents.`,
      inputSchema: {
        brand_id,
        run_id: contentUuid.optional().describe('An earlier run, from other_runs.'),
      },
      annotations: READ,
    },
    async (args) =>
      found(
        await getAgentResultsFor(auth, { brandId: args.brand_id, runId: args.run_id }),
        'Brand not found',
      ),
  );

  server.registerTool(
    'get_ai_agent_task',
    {
      title: 'One task of the AI agents',
      description: `${AGENTS_TOOLS_ABOUT.task} This is a read: nothing of the month is used.`,
      inputSchema: {
        brand_id,
        task_id: contentUuid.describe('The task, from get_ai_agent_results.'),
        changes: changesInput,
      },
      annotations: READ,
    },
    async (args) =>
      found(
        await getAgentTaskFor(auth, {
          brandId: args.brand_id,
          taskId: args.task_id,
          changes: args.changes,
        }),
        'Task not found',
      ),
  );

  server.registerTool(
    'run_ai_agents',
    {
      title: 'Run the AI agents',
      description:
        "Have test AI agents research tasks on the real web and choose, in two calls. WARNING: each task uses one of the workspace's prompts to simulate. The first call, without confirmation_code, starts nothing: it returns what it would use, what is left and a confirmation_code for exactly these tasks. Show the person the tasks with their conditions and countries and both numbers, and ask. Only after they say yes, call it again with the same tasks and that code; a changed task needs a new code. Never send a code the person hasn't said yes to. The agents that are on in the set-up do it; they buy nothing and send no form. Then follow it with get_ai_agent_results. Only when the user asked for it, never as part of exploring. Admins and managers only.",
      inputSchema: {
        brand_id,
        tasks: z.array(taskInput).min(1).max(50).describe('The tasks, one for each thing to do.'),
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
        await runAgentsFor(auth, {
          brandId: args.brand_id,
          tasks: asTasks(args.tasks),
          code: args.confirmation_code,
        }),
        'Brand not found',
      ),
  );
}
