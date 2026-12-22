import { playbookWord } from '@/lib/mcp/playbook-reads';
import { summaryValue } from './activity';
import type { UndoRule, WriteRecord } from './undo';
import { asObject, textOf } from './undo-parts';

/**
 * The log rows of Playbook's writes (the owner's request of 2026-12-05):
 * the goal picked, a step given to someone, skipped or brought back. No Undo
 * window: the same tool puts each back (another goal, assignee_id null,
 * skipped false), as the page's own controls do. The target is the brand's
 * playbook. Server only.
 */

const ROUTE = '/dashboard/action-center/playbook' as const;

const NO_UNDO = {
  targetType: 'playbook',
  windowMs: 0,
  async before() {
    return null;
  },
  async inverse() {
    return 'gone' as const;
  },
  href: () => ROUTE,
};

/** The step's title (its key for one the playbooks don't have). */
const stepWords = (input: Record<string, unknown>) => {
  const key = textOf(input.step);
  return summaryValue(key ? (playbookWord('steps', key) ?? key) : null);
};

const setGoal: UndoRule = {
  ...NO_UNDO,
  async record(input): Promise<WriteRecord> {
    const { brand_id: brandId, goal } = asObject(input);
    const key = textOf(goal);
    return {
      target: { type: 'playbook', id: textOf(brandId) },
      summaryParams: { goal: summaryValue(key ? (playbookWord('options', key) ?? key) : null) },
      undo: null,
    };
  },
};

const assignStep: UndoRule = {
  ...NO_UNDO,
  async record(input): Promise<WriteRecord> {
    const values = asObject(input);
    return {
      target: { type: 'playbook', id: textOf(values.brand_id) },
      summaryParams: {
        step: stepWords(values),
        assigned: typeof values.assignee_id === 'string' ? 'yes' : 'no',
      },
      undo: null,
    };
  },
};

const skipStep: UndoRule = {
  ...NO_UNDO,
  async record(input): Promise<WriteRecord> {
    const values = asObject(input);
    return {
      target: { type: 'playbook', id: textOf(values.brand_id) },
      summaryParams: { step: stepWords(values), skipped: values.skipped === true ? 'yes' : 'no' },
      undo: null,
    };
  },
};

/** Playbook's writes' log rows, by tool name (undo.ts UNDO_RULES). */
export const PLAYBOOK_UNDO_RULES: Readonly<Record<string, UndoRule>> = {
  set_playbook_goal: setGoal,
  assign_playbook_step: assignStep,
  skip_playbook_step: skipStep,
};
