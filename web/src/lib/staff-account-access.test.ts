import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import { accountTrialOf } from './account-trial';
import { handOverOf } from './hand-over';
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
const trial: AccountAccess = {
  level: 'trial',
  rights: presets,
  closed: [...TRIAL_CLOSED],
  days: 14,
};

describe('parseAccess', () => {
  it('takes a whole access, and nothing less or out of range', () => {
    expect(parseAccess(trial)).toEqual(trial);
    expect(parseAccess({ ...trial, level: 'open' })).toBeNull();
    expect(parseAccess({ ...trial, closed: ['billing'] })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, audits: -1 } })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, audits: 1.5 } })).toBeNull();
    expect(parseAccess({ ...trial, rights: { ...presets, aiUsd: 501 } })).toBeNull();
    expect(parseAccess({ ...trial, days: null })).toEqual({ ...trial, days: null });
    expect(parseAccess({ ...trial, days: 0 })).toBeNull();
    expect(parseAccess({ ...trial, days: 366 })).toBeNull();
    expect(parseAccess({ level: 'trial', closed: [] })).toBeNull();
    expect(parseAccess(null)).toBeNull();
  });
});

describe('a trial', () => {
  const own = { allowedScrapers: ['chatgpt-web'], maxPlatforms: 1 };
  const columns = accessColumns(row({ plan_overrides: own }), trial, START);
  const stored = { ...row(), ...columns };

  it('reads back as it was set, and keeps the account’s own platforms', () => {
    expect(accessOf(stored, true)).toEqual({ ...trial, opened: null, until: null, ended: false });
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
      maxPrompts: 100,
      maxSiteAudits: 25,
      maxBriefGenerations: 10,
      maxOpportunitiesPerMonth: 10,
      improveMonthlyBudgetUsd: 5,
    });
    expect(accountTrialOf(limits)).toEqual({
      since: START.toISOString(),
      addedPrompts: 100,
      contents: 10,
      chatQuestions: 20,
      simulatedPrompts: 20,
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

  it('keeps its simulated prompts where the card doesn’t show them, and reads 20 without any', () => {
    const unsaid = { ...trial, rights: { ...presets, simulatedPrompts: undefined } };
    expect(parseAccess(unsaid)?.rights).not.toHaveProperty('simulatedPrompts');
    expect(parseAccess({ ...trial, rights: { ...presets, simulatedPrompts: 501 } })).toBeNull();
    const old = { ...row(), ...accessColumns(row(), unsaid, START) };
    expect(accountTrialOf(old.plan_overrides)).not.toHaveProperty('simulatedPrompts');
    expect(accessOf(old, true).rights.simulatedPrompts).toBe(20);
    const given = { ...trial, rights: { ...presets, simulatedPrompts: 35 } };
    const set = { ...row(), ...accessColumns(row(), given, START) };
    expect(accountTrialOf(accessColumns(set, unsaid, START).plan_overrides)).toMatchObject({
      simulatedPrompts: 35,
    });
  });

  it('keeps its settings while read only', () => {
    for (const level of ['read_only', 'closed'] as const) {
      const paused = accessColumns(stored, { ...trial, level }, START);
      expect(paused.automation_settings).toEqual(columns.automation_settings);
      expect(paused.prompt_writing).toEqual(columns.prompt_writing);
      expect(paused.plan_overrides).toEqual({
        ...(columns.plan_overrides as object),
        handOver: { access: level, days: 14, opened: null, until: null },
      });
      expect(accessOf({ ...row(), ...paused }, false)).toMatchObject({ level, rights: presets });
    }
  });

  it('counts its days from the first sign-in, whatever staff change after it', () => {
    const opened = {
      ...stored,
      plan_overrides: {
        ...(columns.plan_overrides as object),
        handOver: {
          access: 'trial',
          days: 14,
          opened: '2027-01-08T10:00:00.000Z',
          until: '2027-01-22T10:00:00.000Z',
        },
      },
    };
    expect(accessOf(opened, true)).toMatchObject({ until: '2027-01-22T10:00:00.000Z' });
    const longer = accessColumns(opened, { ...trial, days: 30 }, START);
    expect(handOverOf(longer.plan_overrides)?.until).toBe('2027-02-07T10:00:00.000Z');
    const endless = accessColumns(opened, { ...trial, days: null }, START);
    expect(handOverOf(endless.plan_overrides)).toMatchObject({ days: null, until: null });
  });

  it('is still a trial once its days are over', () => {
    const over = {
      ...stored,
      plan_overrides: {
        ...(columns.plan_overrides as object),
        handOver: { access: 'trial', days: 1, opened: '2026-01-01', until: '2026-01-02' },
      },
    };
    expect(accessOf(over, false)).toMatchObject({ level: 'trial', ended: true });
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
