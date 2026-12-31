import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import { accountTrialOf } from './account-trial';
import { planFromOrgRow } from './guards/plan-row';
import {
  accessColumns,
  accessOf,
  parseAccess,
  TRIAL_CLOSED,
  TRIAL_RIGHTS,
  type AccessRow,
  type AccountAccess,
} from './staff-account-access';

const START = new Date('2027-01-05T09:00:00Z');
const row = (over: Partial<AccessRow> = {}): AccessRow => ({
  subscription_status: 'active',
  plan_overrides: null,
  automation_settings: {},
  prompt_writing: {},
  ...over,
});
const presets = Object.fromEntries(
  TRIAL_RIGHTS.map((r) => [r.key, r.preset]),
) as AccountAccess['rights'];
const trial: AccountAccess = { level: 'trial', rights: presets, closed: [...TRIAL_CLOSED] };

describe('parseAccess', () => {
  it('takes a whole access, and nothing less or out of range', () => {
    expect(parseAccess(trial)).toEqual(trial);
    expect(parseAccess({ ...trial, level: 'open' })).toBeNull();
    expect(parseAccess({ ...trial, closed: ['billing'] })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, audits: -1 } })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, audits: 1.5 } })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, aiUsd: 501 } })).toBeNull();
    expect(parseAccess({ level: 'trial', closed: [] })).toBeNull();
    expect(parseAccess(null)).toBeNull();
  });
});

describe('a trial', () => {
  const own = { allowedScrapers: ['chatgpt-web'], maxPlatforms: 1 };
  const columns = accessColumns(row({ plan_overrides: own }), trial, START);
  const stored = { ...row(), ...columns };

  it('reads back as it was set, and keeps the account’s own platforms', () => {
    expect(accessOf(stored, true)).toEqual(trial);
    expect(columns.plan_overrides).toMatchObject(own);
  });

  it('becomes the plan’s limits, with the closed features gone', () => {
    process.env.NEXT_PUBLIC_IS_CLOUD = 'true';
    const { limits } = planFromOrgRow({
      plan: 'enterprise',
      subscription_status: 'active',
      plan_overrides: columns.plan_overrides,
    });
    expect(limits).toMatchObject({
      maxBrands: 1,
      maxPrompts: 50,
      maxSiteAudits: 5,
      maxBriefGenerations: 3,
      maxOpportunitiesPerMonth: 5,
      improveMonthlyBudgetUsd: 5,
    });
    expect(accountTrialOf(limits)).toEqual({
      since: START.toISOString(),
      addedPrompts: 50,
      contents: 3,
      chatQuestions: 20,
      filesClosed: true,
    });
    for (const closed of ['ai_agent', 'api_access', 'answer_export', 'warehouse_export'] as const) {
      expect(PLANS.enterprise.limits.features).toContain(closed);
      expect(limits.features).not.toContain(closed);
    }
    expect(limits.features).toContain('prompt_suggestions');
  });

  it('saves files once staff open data exports', () => {
    const open = accessColumns(
      row(),
      { ...trial, closed: trial.closed.filter((c) => c !== 'exports') },
      START,
    );
    expect(accountTrialOf(open.plan_overrides)).not.toHaveProperty('filesClosed');
  });

  it('turns the daily jobs off, but not sentiment', () => {
    expect(columns.automation_settings).toMatchObject({
      action_center: { enabled: false },
      content_opportunities: { enabled: false },
      site_audit: { enabled: false },
    });
    expect(columns.automation_settings).not.toHaveProperty('sentiment');
  });

  it('keeps its start when its rights change', () => {
    const later = accessColumns(
      stored,
      { ...trial, rights: { ...presets, contents: 10 } },
      new Date('2027-01-09T09:00:00Z'),
    );
    expect(accountTrialOf(later.plan_overrides)).toMatchObject({
      since: START.toISOString(),
      contents: 10,
    });
  });

  it('keeps its settings while read only', () => {
    const paused = accessColumns(stored, { ...trial, level: 'read_only' }, START);
    expect(paused).toEqual(columns);
    expect(accessOf(stored, false).level).toBe('read_only');
  });

  it('leaves only the account’s own settings once it is open in full', () => {
    const full = accessColumns(stored, { ...trial, level: 'full' }, START);
    expect(full).toEqual({ plan_overrides: own, automation_settings: {}, prompt_writing: {} });
    expect(accessOf({ ...row(), ...full }, true).level).toBe('full');
  });
});

it('changes nothing on an account that never had a trial', () => {
  const contract = row({
    plan_overrides: { maxPrompts: 900 },
    prompt_writing: { monthly: 7 },
    automation_settings: { action_center: { enabled: false } },
  });
  expect(accessColumns(contract, { ...trial, level: 'full' }, START)).toEqual({
    plan_overrides: { maxPrompts: 900 },
    automation_settings: { action_center: { enabled: false } },
    prompt_writing: { monthly: 7 },
  });
});
