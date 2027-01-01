// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLANS, type PlanLimits } from '@/config/plans';
import { planFromOrgRow } from '@/lib/guards/plan-row';
import {
  CONTRACT_PLAN_IDS,
  agencyPricing,
  contractMonthlyUsd,
  contractPlanColumns,
  contractPlanMetadata,
  contractPlanOf,
  contractPlanOfMetadata,
  contractPlanOverrides,
  endedContractPlanColumns,
  isContractPlanId,
  withAgencyFeatures,
} from './agency-plans';
// The server's copy of the plans (no imports of its own): its Enterprise has the same keys.
import { PLANS as SERVER_PLANS } from '../../../server/src/config/plans.js';

/**
 * Agency contract plans (00618): a preset is merged over Enterprise's
 * limits, most of them unlimited, so it must set every key Enterprise's
 * limits have, and leave none unlimited that Growth caps.
 */

const enterpriseKeys = [
  ...new Set([
    ...Object.keys(PLANS.enterprise.limits),
    ...Object.keys((SERVER_PLANS as { enterprise: { limits: object } }).enterprise.limits),
  ]),
];

describe('contractPlanOverrides', () => {
  it.each(CONTRACT_PLAN_IDS)(
    '%s sets every key Enterprise has, none unlimited by accident',
    (id) => {
      const preset = contractPlanOverrides(id) as unknown as Record<string, unknown>;
      const growth = PLANS.growth.limits as unknown as Record<string, unknown>;
      for (const key of enterpriseKeys) {
        expect(preset[key], key).toBeDefined();
        // -1 is unlimited: only where Growth is unlimited too (its team members).
        if (preset[key] === -1) expect(growth[key], key).toBe(-1);
      }
    },
  );

  it("is Growth's limits with the agency's values on top", () => {
    const growth = PLANS.growth.limits;
    const agency10 = contractPlanOverrides('agency_10');
    const agency25 = contractPlanOverrides('agency_25');
    const values = (preset: PlanLimits) => ({
      maxBrands: preset.maxBrands,
      maxPrompts: preset.maxPrompts,
      maxPlatforms: preset.maxPlatforms,
      improveMonthlyBudgetUsd: preset.improveMonthlyBudgetUsd,
      maxBriefGenerations: preset.maxBriefGenerations,
      maxOpportunitiesPerMonth: preset.maxOpportunitiesPerMonth,
      maxSiteAudits: preset.maxSiteAudits,
      maxVolumeAnalyses: preset.maxVolumeAnalyses,
      maxDailyOnDemand: preset.maxDailyOnDemand,
      maxBotEventsPerMonth: preset.maxBotEventsPerMonth,
      maxBotRawRecordsPerMonth: preset.maxBotRawRecordsPerMonth,
    });
    expect(values(agency10)).toEqual({
      maxBrands: 10,
      maxPrompts: 1000,
      maxPlatforms: growth.maxPlatforms,
      improveMonthlyBudgetUsd: 60,
      maxBriefGenerations: 125,
      maxOpportunitiesPerMonth: 125,
      maxSiteAudits: 1250,
      maxVolumeAnalyses: 25,
      maxDailyOnDemand: growth.maxDailyOnDemand,
      maxBotEventsPerMonth: 5_000_000,
      maxBotRawRecordsPerMonth: 50_000_000,
    });
    expect(values(agency25)).toEqual({
      maxBrands: 25,
      maxPrompts: 2250,
      maxPlatforms: growth.maxPlatforms,
      improveMonthlyBudgetUsd: 150,
      maxBriefGenerations: 300,
      maxOpportunitiesPerMonth: 300,
      maxSiteAudits: 3000,
      maxVolumeAnalyses: 60,
      maxDailyOnDemand: growth.maxDailyOnDemand,
      maxBotEventsPerMonth: 12_500_000,
      maxBotRawRecordsPerMonth: 125_000_000,
    });
    expect([agency10.contractMonthlyUsd, agency25.contractMonthlyUsd]).toEqual([890, 1790]);
    expect([contractMonthlyUsd('agency_10'), contractMonthlyUsd('agency_25')]).toEqual([890, 1790]);
    // The relevance budget is 0.1% of the price, as each plan's own.
    expect(agency10.relevanceMonthlyBudgetUsd).toBeCloseTo(890 * 0.001);
    expect(agency25.relevanceMonthlyBudgetUsd).toBeCloseTo(1790 * 0.001);
    // The rest is Growth's.
    for (const key of [
      'maxTeamMembers',
      'maxDomainsPerBrand',
      'maxOpportunitiesPerRequest',
      'maxCatalogProducts',
      'maxStorageGb',
      'onDemandCooldownMinutes',
    ] as const) {
      expect(agency10[key], key).toBe(growth[key]);
      expect(agency25[key], key).toBe(growth[key]);
    }
    expect(agency10.allowedModels).toEqual(growth.allowedModels);
    expect('allowedScrapers' in agency10).toBe(false);
  });

  it("has Growth's features, custom roles, idle sign-out and the activity log: no SSO, no SIEM stream", () => {
    for (const id of CONTRACT_PLAN_IDS) {
      const { features } = contractPlanOverrides(id);
      expect(features).toEqual([
        ...PLANS.growth.limits.features,
        'custom_roles',
        'idle_sign_out',
        'audit_log',
      ]);
      expect(features).not.toContain('sso_saml');
      expect(features).not.toContain('log_stream');
    }
  });

  it('keeps the AI budget at or above Enterprise’s floor, which the server holds it to', () => {
    for (const id of CONTRACT_PLAN_IDS) {
      expect(contractPlanOverrides(id).improveMonthlyBudgetUsd).toBeGreaterThanOrEqual(
        PLANS.enterprise.limits.improveMonthlyBudgetUsd,
      );
    }
  });

  it('is a fresh copy each time, safe to store', () => {
    const a = contractPlanOverrides('agency_10');
    a.features = [];
    expect(contractPlanOverrides('agency_10').features).toEqual(
      withAgencyFeatures(PLANS.growth.limits.features),
    );
    expect(JSON.parse(JSON.stringify(contractPlanOverrides('agency_25')))).toEqual(
      contractPlanOverrides('agency_25'),
    );
  });
});

describe('the workspace plan with a contract plan', () => {
  beforeEach(() => vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true'));
  afterEach(() => vi.unstubAllEnvs());

  it("reads as Enterprise with the preset's limits and its name", () => {
    const plan = planFromOrgRow({
      plan: 'enterprise',
      subscription_status: 'active',
      plan_overrides: contractPlanOverrides('agency_10'),
      contract_plan: 'agency_10',
    });
    expect(plan.id).toBe('enterprise');
    expect(plan.contractPlan).toBe('agency_10');
    expect(plan.limits.maxBrands).toBe(10);
    expect(plan.limits.maxPrompts).toBe(1000);
    expect(plan.limits.maxSiteAudits).toBe(1250);
    expect(plan.limits.maxStorageGb).toBe(PLANS.growth.limits.maxStorageGb);
    expect(plan.limits.features).toEqual([
      ...PLANS.growth.limits.features,
      'custom_roles',
      'idle_sign_out',
      'audit_log',
    ]);
  });

  it('gives a preset stored before custom roles existed custom roles when read', () => {
    const stored = {
      ...contractPlanOverrides('agency_25'),
      features: [...PLANS.growth.limits.features],
    };
    const plan = planFromOrgRow({
      plan: 'enterprise',
      subscription_status: 'active',
      plan_overrides: stored,
      contract_plan: 'agency_25',
    });
    expect(plan.limits.features).toContain('custom_roles');
    expect(plan.limits.features.filter((f) => f === 'custom_roles')).toHaveLength(1);
    expect(plan.limits.features).toContain('idle_sign_out');
    expect(plan.limits.features).toContain('audit_log');
    expect(plan.limits.features).not.toContain('log_stream');
  });

  it('leaves a hand-made Enterprise contract’s own features as they are', () => {
    const plan = planFromOrgRow({
      plan: 'enterprise',
      subscription_status: 'active',
      plan_overrides: { features: ['basic_insights'] },
    });
    expect(plan.limits.features).toEqual(['basic_insights']);
  });

  it('names no contract plan on a hand-made Enterprise contract', () => {
    const plan = planFromOrgRow({ plan: 'enterprise', subscription_status: 'active' });
    expect(plan.contractPlan).toBeUndefined();
  });
});

describe('contractPlanOf', () => {
  it('names the contract plan only while the plan is Enterprise', () => {
    expect(contractPlanOf({ plan: 'enterprise', contract_plan: 'agency_25' })).toBe('agency_25');
    expect(contractPlanOf({ plan: 'starter', contract_plan: 'agency_25' })).toBeNull();
    expect(contractPlanOf({ plan: 'enterprise', contract_plan: null })).toBeNull();
    expect(contractPlanOf({ plan: 'enterprise', contract_plan: 'agency_99' })).toBeNull();
    expect(contractPlanOf(null)).toBeNull();
  });

  it('knows the two presets only', () => {
    expect(isContractPlanId('agency_10')).toBe(true);
    expect(isContractPlanId('agency_25')).toBe(true);
    expect(isContractPlanId('enterprise')).toBe(false);
    expect(isContractPlanId(10)).toBe(false);
  });
});

describe('endedContractPlanColumns', () => {
  it('clears the contract plan and its preset when another plan takes over', () => {
    const agency = { contract_plan: 'agency_10' };
    expect(endedContractPlanColumns('starter', agency)).toEqual({
      contract_plan: null,
      plan_overrides: null,
    });
    expect(endedContractPlanColumns('growth', agency)).toEqual({
      contract_plan: null,
      plan_overrides: null,
    });
    expect(endedContractPlanColumns('enterprise', agency)).toEqual({});
  });

  it('never touches an organization without one, a hand-made Enterprise contract included', () => {
    expect(endedContractPlanColumns('starter', { contract_plan: null })).toEqual({});
    expect(endedContractPlanColumns('growth', {})).toEqual({});
    expect(endedContractPlanColumns('starter', null)).toEqual({});
  });
});

/**
 * One way to write a contract plan (agency PR 1): a staff assignment and an
 * agency plan bought in Billing write the same columns and Stripe metadata.
 */
describe('a contract plan’s columns and metadata', () => {
  it('writes Enterprise with the preset’s limits, never as a trial without a card', () => {
    expect(contractPlanColumns('agency_25', null)).toEqual({
      plan: 'enterprise',
      plan_overrides: contractPlanOverrides('agency_25'),
      contract_plan: 'agency_25',
      trial_without_card: false,
    });
  });

  it('keeps the platforms staff picked for an account on a contract plan, and nothing else', () => {
    const picked = { allowedScrapers: ['chatgpt-web', 'gemini-web'], maxPlatforms: 2 };
    const row = {
      plan: 'enterprise',
      contract_plan: 'agency_10',
      plan_overrides: { ...contractPlanOverrides('agency_10'), ...picked, maxBrands: 999 },
    };
    expect(contractPlanColumns('agency_25', row).plan_overrides).toEqual({
      ...contractPlanOverrides('agency_25'),
      ...picked,
    });
    // One that has left the plan, or never picked any, gets the preset.
    for (const other of [
      { ...row, plan: 'starter' },
      { ...row, contract_plan: null },
      { ...row, plan_overrides: contractPlanOverrides('agency_10') },
    ]) {
      expect(contractPlanColumns('agency_25', other).plan_overrides).toEqual(
        contractPlanOverrides('agency_25'),
      );
    }
  });

  it('reads back the preset its metadata names, and only that', () => {
    for (const id of CONTRACT_PLAN_IDS) {
      expect(contractPlanOfMetadata(contractPlanMetadata(id))).toBe(id);
    }
    expect(contractPlanOfMetadata({ plan_id: 'enterprise' })).toBeNull();
    expect(contractPlanOfMetadata({ plan_id: 'growth', contract_plan: 'agency_10' })).toBeNull();
    expect(
      contractPlanOfMetadata({ plan_id: 'enterprise', contract_plan: 'agency_99' }),
    ).toBeNull();
    expect(contractPlanOfMetadata(null)).toBeNull();
  });

  it('prices the monthly plan at its contract price, and a year a fifth off', () => {
    for (const id of CONTRACT_PLAN_IDS) {
      const { monthly, annual } = agencyPricing(id);
      expect(monthly).toBe(contractMonthlyUsd(id));
      expect(Math.round((1 - annual / (monthly * 12)) * 100)).toBe(20);
    }
  });
});
