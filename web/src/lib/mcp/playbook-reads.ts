import { createTranslator } from 'next-intl';
import messages from '../../../messages/en.json';
import type { McpAuthContext } from '@/lib/mcp-auth';
import { getPlaybook, type PlaybookView } from '@/lib/actions/playbooks';
import { ACTION_CENTER_PLAYBOOK } from '@/lib/action-center/tabs';
import { phaseMessages, playbookFor } from '@/lib/playbooks/definitions';
import type { PlaybookStep } from '@/lib/playbooks/state';
import { brandAllowed } from './data';
import { asService } from './chat-facts';

/** The playbook's English words (playbooks.*), as Chat and MCP answers name its goals and steps. */
const tr = createTranslator({ locale: 'en', messages, namespace: 'playbooks' });
const t = (key: string, values?: Record<string, string | number>) =>
  tr(key as never, values as never) as string;

/** A step's or a goal's English name, for a write's card; null for a key the playbooks don't have. */
export function playbookWord(kind: 'steps' | 'options', key: string): string | null {
  const group = (messages.playbooks as Record<string, Record<string, unknown>>)[kind];
  return Object.hasOwn(group, key)
    ? t(`${kind}.${key}.${kind === 'steps' ? 'title' : 'name'}`)
    : null;
}

/** A step as the reads list it: what it is, where it stands, who does it, and the page to do it on. */
function stepRow(step: PlaybookStep) {
  return {
    key: step.key,
    title: t(`steps.${step.key}.title`),
    why: t(`steps.${step.key}.why`),
    state: step.state,
    owner: t(`owners.${step.owner}`),
    assigned: step.assigneeId !== null,
    ...(step.progress ? { progress: step.progress } : {}),
    where: `${ACTION_CENTER_PLAYBOOK}#playbook-step-${step.key}`,
  };
}

/** The playbook as Chat and MCP read it: its goal, the day of the 14, the next step and every phase's steps. */
export function playbookRead(view: PlaybookView) {
  const optionName = (key: string) => t(`options.${key}.name`);
  return {
    site_type: t(`types.${view.type}`),
    // The site type's one goal: every route (`goal` below, kept for set_playbook_goal) leads to it.
    outcome: {
      name: t(`outcomes.${playbookFor(view.type).outcome}.name`),
      measures: t(`outcomes.${playbookFor(view.type).outcome}.measure`),
    },
    started: view.started,
    goal: view.started
      ? {
          key: view.option.key,
          name: optionName(view.option.key),
          measures: t(`goals.${view.option.goal}`),
        }
      : null,
    recommended: {
      key: view.recommendation.option,
      name: optionName(view.recommendation.option),
      // Picked from the brand's prompts (the kind of question most of their
      // searches ask); false: too little data yet, a starting point. Not the
      // share itself (owner, 2026-12-14: no AI search figures).
      from_prompts: view.recommendation.share !== null,
    },
    // Every goal the brand's site type has: set_playbook_goal takes one of these keys.
    goals: playbookFor(view.type).options.map((o) => ({
      key: o.key,
      name: optionName(o.key),
      measures: t(`goals.${o.goal}`),
    })),
    day: view.started ? Math.min(view.day ?? 1, 14) : null,
    // Measured since the start (null before it): prompts then and now, pages made ready, agent runs, audits.
    results: view.results
      ? {
          prompts_at_start: view.results.promptsAtStart,
          prompts_now: view.results.promptsNow,
          pages_ready: view.results.pages,
          agent_runs: view.results.agentRuns,
          audits: view.results.audits,
        }
      : null,
    steps_done: view.complete,
    steps_total: view.total,
    next_step: view.started && view.next ? stepRow(view.next) : null,
    phases: view.phases.map((phase) => ({
      phase: t(phaseMessages(view.type, phase.phase).name),
      done: phase.complete,
      total: phase.steps.length,
      steps: phase.steps.map(stepRow),
    })),
    where: ACTION_CENTER_PLAYBOOK,
  };
}

/**
 * Action Center › Playbook as the brand has it: the brand's 14-day road map
 * for its goal (the recommended one before a goal is picked), each step's
 * state worked out from the brand's data. Null for a brand the caller can't
 * see; the page's own read, run with the service role once it's theirs.
 */
export async function getPlaybookFor(auth: McpAuthContext, params: { brandId: string }) {
  if (!auth.organizationId || !(await brandAllowed(auth, params.brandId))) return null;
  const view = await asService(() => getPlaybook(params.brandId));
  return view ? playbookRead(view) : null;
}
