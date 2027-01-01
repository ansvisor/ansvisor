import { z } from 'zod';
import { getAgentSetup, startAgents } from '@/lib/actions/simulation-agents';
import { contentUuid } from '@/lib/mcp/content-schemas';
import {
  AGENT_REFUSALS,
  getAgentResultsFor,
  getAgentTaskFor,
  wrongTasks,
} from '@/lib/mcp/simulation-agents';
import {
  AGENTS_TOOLS_ABOUT,
  asTasks,
  changesInput,
  taskInput,
} from '@/lib/mcp/simulation-agents-tools';
import { regionLabel } from '@/lib/region';
import { isClosed } from '@/lib/simulation/access';
import { isUsedUp } from '@/lib/simulation/allowance';
import { simulationAgentsEnabled } from '@/lib/simulation/flag';
import { CLOSED_MESSAGE } from '@/lib/simulation/read-access';
import { conditionsText } from '@/lib/simulation/agent-words';
import type { SimulationText } from '@/lib/simulation/words';
import { costLinesFor } from '../card-locale';
import { chatTranslator } from '../run-locale';
import { FIXTURE_IDS, defineTool } from './define-tool';
import { listWords } from './targets';

/**
 * Chat's rows of the simulation's AI agents: MCP's two reads, and a start that
 * always asks, with its tasks and what they use on the card. As the customers'
 * (simulation-tools.ts), with a switch of their own on top.
 */

const brandId = contentUuid.describe('Brand id, from list_brands.');
const BRAND = FIXTURE_IDS.brand;
const ITEM = FIXTURE_IDS.item;
/** Tasks named on the card; the others are counted. */
const SHOWN = 5;
const shared = {
  area: 'simulation',
  planGate: null,
  brandOf: { input: 'brand_id' },
  route: '/dashboard/simulation',
  specRow: 'simulation',
  offerIn: async () => simulationAgentsEnabled(),
} as const;
const read = { ...shared, class: 'read', minRole: 'analyst', costClass: 'C1' } as const;

export const SIMULATION_AGENT_READS = [
  defineTool({
    ...read,
    name: 'get_ai_agent_results',
    description: AGENTS_TOOLS_ABOUT.results,
    labelKey: 'agentResults',
    mcpTool: 'get_ai_agent_results',
    inputSchema: z.object({
      brand_id: brandId,
      run_id: contentUuid.optional().describe('An earlier run, from other_runs.'),
    }),
    run: (ctx, input) => getAgentResultsFor(ctx, { brandId: input.brand_id, runId: input.run_id }),
    fixture: { input: { brand_id: BRAND } },
  }),
  defineTool({
    ...read,
    name: 'get_ai_agent_task',
    description: AGENTS_TOOLS_ABOUT.task,
    labelKey: 'agentTask',
    mcpTool: 'get_ai_agent_task',
    inputSchema: z.object({
      brand_id: brandId,
      task_id: contentUuid.describe('The task, from get_ai_agent_results.'),
      changes: changesInput,
    }),
    run: (ctx, input) =>
      getAgentTaskFor(ctx, {
        brandId: input.brand_id,
        taskId: input.task_id,
        changes: input.changes,
      }),
    fixture: { input: { brand_id: BRAND, task_id: ITEM } },
  }),
];

export const SIMULATION_AGENT_WRITES = [
  defineTool({
    ...shared,
    name: 'run_ai_agents',
    class: 'write',
    description:
      "Have test AI agents research tasks on the real web and choose, 100 tries each. Each task uses one of the workspace's prompts to simulate; one that gives no result isn't counted. The card shows the person each task with its conditions. It runs in the background: follow it with get_ai_agent_results. Only what the person asked for.",
    defaultPolicy: 'ask',
    maxPolicy: 'ask',
    flags: { costCard: true },
    minRole: 'manager',
    costClass: 'C3',
    labelKey: 'startAiAgents',
    mcpTool: 'run_ai_agents',
    batch: { field: 'tasks' },
    inputSchema: z.object({
      brand_id: brandId,
      tasks: z.array(taskInput).min(1).max(50).describe('The tasks, one for each thing to do.'),
    }),
    run: async (_ctx, input) => {
      const got = await getAgentSetup(input.brand_id);
      if (!got.ok)
        return isClosed(got.failure) ? { ...got, message: CLOSED_MESSAGE[got.failure] } : got;
      const { behaviours, allowance } = got.setup;
      if (isUsedUp(allowance))
        return { ok: false, failure: 'used_up', message: CLOSED_MESSAGE.used_up };
      const tasks = asTasks(input.tasks);
      const wrong = wrongTasks(got.setup, tasks);
      if (wrong) return { ok: false, failure: 'invalid', message: wrong };
      const started = await startAgents(
        input.brand_id,
        { choose: behaviours.choose, inform: behaviours.inform },
        tasks,
      );
      return started.ok || !AGENT_REFUSALS[started.failure]
        ? started
        : { ...started, message: AGENT_REFUSALS[started.failure] };
    },
    target: async (input, run) => {
      const [setup, cost, t] = await Promise.all([
        getAgentSetup(input.brand_id).catch(() => null),
        costLinesFor(run.locale),
        chatTranslator(run.locale, 'simulation') as Promise<unknown> as Promise<SimulationText>,
      ]);
      const count = input.tasks.length;
      const allowance = setup?.ok ? setup.setup.allowance : undefined;
      const countries = setup?.ok ? setup.setup.countries : [];
      const home = countries[0]?.code;
      // The brand's only country goes without saying.
      const places = new Set(
        input.tasks.flatMap((task) => task.country ?? (countries.length > 1 && home ? [home] : [])),
      );
      const numbers = new Intl.NumberFormat(run.locale);
      // From the fields themselves: what the model wrote may leave them out.
      const lines = input.tasks.slice(0, SHOWN).map((task) => {
        const at = task.country ?? home;
        const says =
          task.kind === 'choose' &&
          [
            task.goal && t(`aiAgents.tasks.aims.${task.goal}`),
            conditionsText(
              t,
              { number: (n) => numbers.format(n) },
              {
                budget: task.budget ?? null,
                days: task.days ?? null,
                place: task.place || null,
                currency: countries.find((c) => c.code === at)?.currency ?? null,
              },
            ),
          ]
            .filter(Boolean)
            .join(' · ');
        return [listWords([task.text]), says && `(${says})`].filter(Boolean).join(' ');
      });
      const rest = count - lines.length;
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
      return (
        [
          // What it uses comes first: that is what the yes is to.
          uses,
          lines.join(', ') + (rest > 0 ? ` +${rest}` : ''),
          [...places].map((code) => regionLabel(code, run.locale)).join(', '),
        ]
          .filter(Boolean)
          .join(' · ') || null
      );
    },
    fixture: {
      input: {
        brand_id: BRAND,
        tasks: [{ prompt_id: ITEM, kind: 'choose', text: 'Find winter boots.' }],
      },
    },
  }),
];
