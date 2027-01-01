// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import type { PlanLimits } from '@/config/plans';

/** What a handed-over account has used of its trial: counted from its start, its own only. */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('@/lib/chat/testing/fake-supabase')).createFakeSupabase(),
}));
const room = vi.hoisted(() => ({ prompts: 49, questions: 20 }));
vi.mock('@/lib/account-trial-room', () => ({
  trialPromptRoom: async () => room.prompts,
  trialQuestionRoom: async () => room.questions,
}));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const { trialRightsUsage } = await import('./account-trial-usage');

const SINCE = '2026-12-10T00:00:00.000Z';
const limits = {
  maxPrompts: 50,
  maxOpportunitiesPerMonth: 5,
  maxSiteAudits: 5,
  trial: { since: SINCE, addedPrompts: 50, contents: 3, chatQuestions: 20 },
} as unknown as PlanLimits;
const row = (used_at: string, over: object = {}) => ({ organization_id: 'org1', used_at, ...over });
const DAY = '2026-12-12T00:00:00.000Z';

beforeEach(() => {
  db.tables = {
    opportunity_usage: [row(DAY), row('2026-12-01T00:00:00.000Z')],
    faq_page_usage: [row(DAY), row(DAY), row(DAY), row(DAY)],
    site_audit_usage: [row(DAY), { ...row(DAY), organization_id: 'other' }],
    prompt_improve_usage: [
      row(DAY, { feature: 'content', content_draft_id: 'd1' }),
      row(DAY, { feature: 'content', content_draft_id: 'd1' }),
      row(DAY, { feature: 'content', content_draft_id: 'd2' }),
      row(DAY, { feature: 'chat', content_draft_id: 'd3' }),
    ],
  };
  db.rpcs = {
    org_prompt_location_usage: () => [{ brand_id: 'b1', locations: 60 }],
    prompt_writing_by_source: () => [{ prompts: 10 }, { prompts: 5 }],
  };
});
afterEach(() => vi.unstubAllEnvs());

it('counts each right from the trial’s start, for its own account', async () => {
  const rights = await trialRightsUsage(limits, { monthly: 50 }, 'org1');
  expect(Object.fromEntries(rights!.map((r) => [r.key, [r.used, r.limit]]))).toEqual({
    // Over the limit reads as all used, never less than nothing left.
    tracked: [50, 50],
    addedPrompts: [1, 50],
    promptSuggestions: [15, 50],
    contentSuggestions: [3, 5],
    contents: [2, 3],
    audits: [1, 5],
    chatQuestions: [0, 20],
  });
});

it('counts the simulated prompts last, only with the simulation on and the trial’s number in force', async () => {
  vi.stubEnv('SIMULATION_ENABLED', 'true');
  db.tables.simulation_allowances = [];
  const asked = vi.fn((..._: unknown[]) => [{ prompts: 7 }]);
  db.rpcs.simulation_prompts_used = asked;
  const last = async (simulatedPrompts?: number) =>
    (await trialRightsUsage(
      { ...limits, trial: { ...limits.trial!, simulatedPrompts } },
      null,
      'org1',
    ))!.at(-1);
  // A trial from before this right existed.
  expect(await last()).toEqual({ key: 'simulatedPrompts', used: 7, limit: 20 });
  expect(asked.mock.calls[0][0]).toEqual({ p_organization_id: 'org1', p_since: SINCE });
  expect(await last(5)).toEqual({ key: 'simulatedPrompts', used: 5, limit: 5 });
  expect((await last(0))!.key).toBe('chatQuestions');
  db.tables.simulation_allowances = [{ organization_id: 'org1', monthly_prompts: 300 }];
  expect((await last())!.key).toBe('chatQuestions');
  vi.stubEnv('SIMULATION_ENABLED', undefined);
  db.tables.simulation_allowances = [];
  expect((await last())!.key).toBe('chatQuestions');
});

it('leaves out a right without a limit, and says nothing without a trial', async () => {
  const rights = await trialRightsUsage({ ...limits, maxSiteAudits: -1 }, null, 'org1');
  const keys = rights!.map((r) => r.key);
  expect(keys).not.toContain('audits');
  expect(keys).not.toContain('promptSuggestions');
  expect(await trialRightsUsage({ maxPrompts: 5 } as PlanLimits, null, 'org1')).toBeNull();
});
