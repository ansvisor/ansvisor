// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PLANS, type Plan } from '@/config/plans';
import {
  NO_PITCHES,
  PITCH_DAYS,
  PITCH_GRACE_DAYS,
  PITCH_LIMITS,
  PITCH_PROMPT_CAP,
  isPitchPromptError,
  pitchDeletesAt,
  pitchDomain,
  pitchDomainCooldownStart,
  pitchExpiresAt,
  pitchLimitsOf,
  pitchPromptPlan,
  pitchRefusal,
  pitchState,
} from './pitch-projects';

const dir = fileURLToPath(new URL('../../../supabase/migrations', import.meta.url));
const file = readdirSync(dir).find((name) => name.startsWith('00677_'));
if (!file) throw new Error('no migration 00677');
const SQL = readFileSync(`${dir}/${file}`, 'utf8')
  .replace(/--[^\n]*/g, '')
  .replace(/\s+/g, ' ')
  .toLowerCase();

/** The body of one function the migration (re)defines. */
const fn = (name: string) => {
  const start = SQL.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`no ${name}`);
  return SQL.slice(start, SQL.indexOf('$$;', SQL.indexOf('$$', start) + 2));
};

const agency = (id: 'agency_10' | 'agency_25', overrides: Record<string, unknown> = {}): Plan => ({
  ...PLANS.enterprise,
  contractPlan: id,
  limits: { ...PLANS.enterprise.limits, ...overrides } as Plan['limits'],
});

describe('pitch projects (00677)', () => {
  it('caps a pitch’s prompts as the database does', () => {
    expect(PITCH_PROMPT_CAP).toBe(25);
    expect(SQL).toContain(
      `create or replace function public.pitch_prompt_cap() returns integer language sql immutable set search_path = '' as $$ select ${PITCH_PROMPT_CAP} $$;`,
    );
  });

  it('leaves pitch brands out of every count the plan limits', () => {
    for (const name of [
      'org_brand_count',
      'org_prompt_location_usage',
      'org_platform_slot_usage',
    ]) {
      expect(fn(name)).toContain('b.pitch_expires_at is null');
      expect(fn(name)).toContain('not b.is_demo');
    }
  });

  it('lets only the server mark a pitch, and no end user resume an ended one', () => {
    const guard = fn('guard_brand_server_columns');
    expect(guard).toContain('new.pitch_expires_at is not null');
    expect(guard).toContain('new.pitch_expires_at is distinct from old.pitch_expires_at');
    expect(guard).toContain('new.pitch_expires_at <= now()');
  });

  it('keeps a pitch’s prompts to its allowance, one location, once a day, on any write path', () => {
    const guard = fn('guard_pitch_prompts');
    expect(guard).toContain('v_active >= public.pitch_prompt_cap()');
    expect(guard).toContain('new.daily_runs > 1');
    expect(guard).toContain(`new.tracking_frequency is distinct from 'daily'`);
    expect(SQL).toContain(
      'before insert or update of is_active, regions, daily_runs, tracking_frequency, prompt_set_id on public.prompts',
    );
    expect(fn('import_prompts')).toContain('v_max := public.pitch_prompt_cap()');
  });

  it('gives the agency plans their pitches, and nobody else unless staff do', () => {
    expect(PITCH_LIMITS).toEqual({
      agency_10: { atOnce: 3, perMonth: 10 },
      agency_25: { atOnce: 5, perMonth: 25 },
    });
    expect(pitchLimitsOf(agency('agency_10'))).toEqual({ atOnce: 3, perMonth: 10 });
    expect(pitchLimitsOf(agency('agency_25'))).toEqual({ atOnce: 5, perMonth: 25 });
    for (const id of ['starter', 'growth', 'enterprise'] as const) {
      expect(pitchLimitsOf(PLANS[id])).toEqual(NO_PITCHES);
    }
    expect(pitchLimitsOf(PLANS.self_hosted)).toEqual(NO_PITCHES);
    // Staff's own numbers (plan_overrides), on an agency or another Enterprise.
    expect(pitchLimitsOf(agency('agency_10', { maxPitchProjects: 4 }))).toEqual({
      atOnce: 4,
      perMonth: 10,
    });
    const enterprise = {
      ...PLANS.enterprise,
      limits: { ...PLANS.enterprise.limits, maxPitchProjects: 2, maxPitchesPerMonth: 6 },
    } as Plan;
    expect(pitchLimitsOf(enterprise)).toEqual({ atOnce: 2, perMonth: 6 });
    // A value that isn't a whole count is ignored.
    expect(pitchLimitsOf(agency('agency_10', { maxPitchProjects: -1 })).atOnce).toBe(3);
  });

  it('refuses a new pitch past the running or the monthly limit', () => {
    const limits = { atOnce: 3, perMonth: 10 };
    expect(pitchRefusal(limits, { running: 2, startedThisMonth: 7 })).toBeNull();
    expect(pitchRefusal(limits, { running: 3, startedThisMonth: 7 })).toBe('running_full');
    expect(pitchRefusal(limits, { running: 0, startedThisMonth: 10 })).toBe('month_full');
    expect(pitchRefusal(NO_PITCHES, { running: 0, startedThisMonth: 0 })).toBe('not_offered');
  });

  it('runs 7 days and is deleted 14 days after it ends', () => {
    const start = new Date('2026-12-21T10:00:00Z');
    expect(PITCH_DAYS).toBe(7);
    expect(PITCH_GRACE_DAYS).toBe(14);
    expect(pitchExpiresAt(start).toISOString()).toBe('2026-12-28T10:00:00.000Z');
    expect(pitchDeletesAt(pitchExpiresAt(start)).toISOString()).toBe('2027-01-11T10:00:00.000Z');
  });

  it('reads a brand’s state: ordinary, days left, or ended with its deletion day', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(pitchState(null, now)).toEqual({ kind: 'brand' });
    expect(pitchState('not a date', now)).toEqual({ kind: 'brand' });
    expect(pitchState('2026-12-28T10:00:00Z', now)).toMatchObject({
      kind: 'running',
      daysLeft: 5,
    });
    // A part of a day left reads as one.
    expect(pitchState('2026-12-23T11:00:00Z', now)).toMatchObject({ daysLeft: 1 });
    const ended = pitchState('2026-12-20T10:00:00Z', now);
    expect(ended.kind).toBe('ended');
    expect(ended.kind === 'ended' && ended.deletesAt.toISOString()).toBe(
      '2027-01-03T10:00:00.000Z',
    );
  });

  it('compares websites without scheme, www, path or port', () => {
    expect(pitchDomain('https://www.Northwind.bike/shop?x=1')).toBe('northwind.bike');
    expect(pitchDomain('northwind.bike:8080')).toBe('northwind.bike');
    expect(pitchDomain(' northwind.bike. ')).toBe('northwind.bike');
    expect(pitchDomain('   ')).toBe('');
    expect(pitchDomainCooldownStart(new Date('2026-12-23T00:00:00Z')).toISOString()).toBe(
      '2026-09-24T00:00:00.000Z',
    );
  });

  it('measures a pitch’s prompts against its own allowance', () => {
    const plan = pitchPromptPlan(PLANS.growth);
    expect(plan.limits.maxPrompts).toBe(PITCH_PROMPT_CAP);
    expect(plan.limits.maxBrands).toBe(PLANS.growth.limits.maxBrands);
    expect(isPitchPromptError('pitch_prompt_limit: a pitch project tracks at most 25')).toBe(true);
    expect(isPitchPromptError('duplicate key')).toBe(false);
  });
});
