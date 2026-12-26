import { describe, expect, it } from 'vitest';
import {
  choiceFor,
  choicesFromRows,
  defaultChoices,
  NOTIFICATION_KIND_SPECS,
  rowsFromChoices,
} from './notification-preferences';

/**
 * A person's own e-mail choices (00554): until they save, every optional
 * e-mail is off but the AI budget and the trial's tips (#3817); what they
 * save wins.
 */

describe('every optional e-mail starts off (#3817)', () => {
  it('starts them all off but the AI budget and trial tips, whatever the role', () => {
    const on = Object.entries(defaultChoices().all)
      .filter(([, choice]) => choice !== 'off')
      .map(([kind]) => kind)
      .sort();
    expect(on).toEqual(['ai_usage', 'trial_tips']);
    expect(NOTIFICATION_KIND_SPECS.some((spec) => 'adminFallback' in spec)).toBe(false);
    expect(defaultChoices().brands).toEqual({});
  });

  it('keeps what someone saved, and the default for the kinds they did not', () => {
    const choices = choicesFromRows([
      { kind: 'due_actions', brand_id: null, frequency: 'daily' },
      { kind: 'daily_pulse', brand_id: 'b1', frequency: 'weekly' },
      { kind: 'trial_tips', brand_id: null, frequency: 'off' },
    ]);
    expect(choices.all.due_actions).toBe('daily');
    expect(choiceFor(choices, 'daily_pulse', 'b1')).toBe('weekly');
    expect(choiceFor(choices, 'daily_pulse', 'b2')).toBe('off');
    expect(choices.all.trial_tips).toBe('off');
    expect(choices.all.weekly_actions).toBe('off');
    expect(choices.all.monthly_summary).toBe('off');
    expect(choices.all.ai_usage).toBe('on');
  });
});

describe('rows and choices', () => {
  it('saves every kind for All my brands and a brand only where it differs', () => {
    const choices = defaultChoices();
    choices.all.daily_pulse = 'daily';
    choices.brands = {
      b1: { daily_pulse: 'off', traffic_digest: 'weekly' },
      // Not one of theirs.
      other: { daily_pulse: 'weekly' },
    };
    const rows = rowsFromChoices(choices, { brandIds: ['b1'], isAdmin: true });
    expect(rows.filter((row) => row.brand_id !== null)).toEqual([
      { kind: 'daily_pulse', brand_id: 'b1', frequency: 'off', delivery: 'per_brand' },
      { kind: 'traffic_digest', brand_id: 'b1', frequency: 'weekly', delivery: 'per_brand' },
    ]);
    expect(rows.filter((row) => row.brand_id === null)).toHaveLength(14);
    expect(choicesFromRows(rows)).toEqual({
      ...choices,
      brands: { b1: { daily_pulse: 'off', traffic_digest: 'weekly' } },
    });
  });

  it("drops a choice a kind doesn't offer, and the Account e-mails for a non-Admin", () => {
    const choices = defaultChoices();
    (choices.all as Record<string, string>).traffic_digest = 'instant';
    (choices.brands as Record<string, Record<string, string>>).b1 = { ai_usage: 'off' };
    const rows = rowsFromChoices(choices, { brandIds: ['b1'], isAdmin: false });
    expect(rows.find((row) => row.kind === 'traffic_digest')?.frequency).toBe('off');
    expect(rows.some((row) => row.kind === 'ai_usage')).toBe(false);
    expect(rows.some((row) => row.brand_id === 'b1')).toBe(false);
  });

  it('keeps Trial tips on by default, for everyone, as a workspace choice', () => {
    expect(defaultChoices().all.trial_tips).toBe('on');
    const choices = defaultChoices();
    choices.all.trial_tips = 'off';
    (choices.brands as Record<string, Record<string, string>>).b1 = { trial_tips: 'on' };
    const rows = rowsFromChoices(choices, { brandIds: ['b1'], isAdmin: false });
    expect(rows.filter((row) => row.kind === 'trial_tips')).toEqual([
      { kind: 'trial_tips', brand_id: null, frequency: 'off', delivery: 'per_brand' },
    ]);
  });

  it('starts the Monthly summary and Change alerts off for Admins too', () => {
    expect(defaultChoices().all.monthly_summary).toBe('off');
    expect(defaultChoices().all.change_alerts).toBe('off');
    const saved = [{ kind: 'daily_pulse', brand_id: null, frequency: 'weekly' }];
    expect(choicesFromRows(saved).all.monthly_summary).toBe('off');
    const rows = rowsFromChoices(choicesFromRows(saved), { brandIds: [], isAdmin: true });
    expect(rows.find((row) => row.kind === 'monthly_summary')?.frequency).toBe('off');
  });

  it('reads saved rows, leaving out what no longer fits', () => {
    const choices = choicesFromRows([
      { kind: 'daily_pulse', brand_id: null, frequency: 'weekly', delivery: 'per_brand' },
      { kind: 'daily_pulse', brand_id: 'b2', frequency: 'off' },
      { kind: 'unknown', brand_id: null, frequency: 'on' },
      { kind: 'traffic_digest', brand_id: null, frequency: 'notable' },
    ]);
    expect(choices.all.daily_pulse).toBe('weekly');
    // A choice the kind doesn't offer: its default, Off.
    expect(choices.all.traffic_digest).toBe('off');
    expect(choices.brands).toEqual({ b2: { daily_pulse: 'off' } });
  });
});
