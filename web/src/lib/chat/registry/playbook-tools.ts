import { z } from 'zod';
import { contentUuid } from '@/lib/mcp/content-schemas';
import { playbookWord } from '@/lib/mcp/playbook-reads';
import { assignPlaybookStep, skipPlaybookStep, startPlaybook } from '@/lib/actions/playbooks';
import { PLAYBOOK_FAILURES } from '@/lib/mcp/playbook-writes';
import { FIXTURE_IDS, defineTool } from './define-tool';

/**
 * Chat's Playbook WRITE rows (the owner's request of 2026-12-05): pick or
 * change the goal, give a step to someone, skip a step or bring it back, as
 * Action Center › Playbook does them: the page's own server actions, as
 * the signed-in member, so 00584's rules (Admins and Managers) decide. A
 * refusal comes back in the MCP tools' words (lib/mcp/playbook-writes.ts).
 */

const brandId = contentUuid.describe('Brand id, from list_brands.');
const step = z.string().trim().min(1).max(80).describe("A step key from get_playbook's phases.");
const ROUTE = '/dashboard/action-center/playbook';
const AFTER = 'Read get_playbook after it to see the playbook as it is now.';

/** A refusal in words the model can pass on; anything else as it came. */
const said = <T extends { ok?: boolean; failure?: keyof typeof PLAYBOOK_FAILURES }>(result: T) =>
  result.ok === false && result.failure ? { error: PLAYBOOK_FAILURES[result.failure] } : result;

export const PLAYBOOK_WRITES = [
  defineTool({
    name: 'set_playbook_goal',
    class: 'write',
    area: 'action_center',
    description: `Start the brand's 14-day Playbook on a goal, or change its goal, as the page's goal picker does. goal is a key from get_playbook's goals (its recommended goal is a good default). Changing the goal keeps the day of the 14 and the steps already done. ${AFTER}`,
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C0',
    labelKey: 'playbookGoal',
    route: ROUTE,
    mcpTool: 'set_playbook_goal',
    specRow: 'Playbook writes',
    inputSchema: z.object({
      brand_id: brandId,
      goal: z.string().trim().min(1).max(80).describe("A goal key from get_playbook's goals."),
    }),
    run: async (_ctx, input) => said(await startPlaybook(input.brand_id, input.goal)),
    target: (input) => playbookWord('options', input.goal),
    fixture: { input: { brand_id: FIXTURE_IDS.brand, goal: 'compare' } },
  }),
  defineTool({
    name: 'assign_playbook_step',
    class: 'write',
    area: 'action_center',
    description: `Give one Playbook step to a person of the organization who can see the brand, or take it back (assignee_id null). ${AFTER}`,
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C0',
    labelKey: 'playbookAssign',
    route: ROUTE,
    mcpTool: 'assign_playbook_step',
    specRow: 'Playbook writes',
    inputSchema: z.object({
      brand_id: brandId,
      step,
      assignee_id: contentUuid
        .nullable()
        .describe("The person's user id, or null to take the step back."),
    }),
    run: async (_ctx, input) =>
      said(await assignPlaybookStep(input.brand_id, input.step, input.assignee_id)),
    target: (input) => playbookWord('steps', input.step),
    fixture: {
      input: { brand_id: FIXTURE_IDS.brand, step: 'google', assignee_id: null },
    },
  }),
  defineTool({
    name: 'skip_playbook_step',
    class: 'write',
    area: 'action_center',
    description: `Skip one Playbook step the brand doesn't need (it then counts as done), or bring a skipped step back (skipped false). Steps tick themselves from the brand's data: skip only a step the person says doesn't apply. ${AFTER}`,
    defaultPolicy: 'ask_full_auto',
    maxPolicy: 'always',
    minRole: 'manager',
    planGate: null,
    brandOf: { input: 'brand_id' },
    costClass: 'C0',
    labelKey: 'playbookSkip',
    route: ROUTE,
    mcpTool: 'skip_playbook_step',
    specRow: 'Playbook writes',
    inputSchema: z.object({
      brand_id: brandId,
      step,
      skipped: z.boolean().describe('true skips the step; false brings it back.'),
    }),
    run: async (_ctx, input) =>
      said(await skipPlaybookStep(input.brand_id, input.step, input.skipped)),
    target: (input) => playbookWord('steps', input.step),
    fixture: { input: { brand_id: FIXTURE_IDS.brand, step: 'google', skipped: true } },
  }),
];
