// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS } from '@/config/plans';

/** What is left of a trial's own rights: prompts added and questions asked since it started. */

const db = vi.hoisted(() => ({
  count: 0 as number | null,
  error: null as unknown,
  org: null as unknown,
  calls: [] as unknown[][],
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: (...args: unknown[]) => (db.calls.push([table, ...args]), query),
        maybeSingle: async () => ({ data: db.org, error: db.error }),
        gte: async (...args: unknown[]) => (
          db.calls.push([table, ...args]),
          { count: db.count, error: db.error }
        ),
      };
      return query;
    },
  },
}));

const { trialFilesClosed, trialPromptRoom, trialQuestionRoom } =
  await import('./account-trial-room');

const since = '2027-01-05T09:00:00.000Z';
const limits = {
  ...PLANS.enterprise.limits,
  trial: { since, addedPrompts: 50, contents: 3, chatQuestions: 20 },
};

beforeEach(() => {
  db.count = 0;
  db.error = null;
  db.calls = [];
});

describe('a trial’s own rights', () => {
  it('leaves what wasn’t used since it started, in this workspace alone', async () => {
    db.count = 49;
    expect(await trialPromptRoom(limits, 'org-1')).toBe(1);
    expect(db.calls).toEqual([
      ['prompts', 'prompt_sets.brands.organization_id', 'org-1'],
      ['prompts', 'created_at', since],
    ]);
    db.count = 23;
    expect(await trialQuestionRoom(limits, 'org-1')).toBe(0);
    expect(db.calls).toContainEqual([
      'chat_messages',
      'chat_conversations.organization_id',
      'org-1',
    ]);
  });

  it('counts nothing without a trial', async () => {
    expect(await trialPromptRoom(PLANS.growth.limits, 'org-1')).toBeNull();
    expect(await trialQuestionRoom(PLANS.growth.limits, 'org-1')).toBeNull();
    expect(db.calls).toEqual([]);
  });

  it('never reads a failure as room', async () => {
    db.error = { message: 'down' };
    await expect(trialPromptRoom(limits, 'org-1')).rejects.toThrow('down');
  });

  it('saves no files only where staff closed them, on Enterprise', async () => {
    const trial = { ...limits.trial, filesClosed: true };
    db.org = { plan: 'enterprise', plan_overrides: { trial } };
    expect(await trialFilesClosed('org-1')).toBe(true);
    db.org = { plan: 'enterprise', plan_overrides: { trial: limits.trial } };
    expect(await trialFilesClosed('org-1')).toBe(false);
    db.org = { plan: 'growth', plan_overrides: { trial } };
    expect(await trialFilesClosed('org-1')).toBe(false);
    db.error = { message: 'down' };
    await expect(trialFilesClosed('org-1')).rejects.toThrow('down');
  });
});
