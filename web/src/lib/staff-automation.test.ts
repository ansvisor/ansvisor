import { describe, expect, it } from 'vitest';
import {
  AUTOMATION_JOBS,
  MAX_MONTHLY_CAP,
  capFromInput,
  parseAutomationSettings,
  settingsFromStored,
  storedFromSettings,
  type AutomationSettings,
} from './staff-automation';

/**
 * A workspace's automatic jobs on its staff page (00631, scale plan PR 6):
 * what the card sends is checked before anything is saved, and a job left
 * on with no cap is stored as nothing, as the server reads a missing entry.
 */

const allOn = (): AutomationSettings =>
  Object.fromEntries(
    AUTOMATION_JOBS.map((job) => [job, { enabled: true, monthlyCap: null }]),
  ) as AutomationSettings;

describe('parseAutomationSettings', () => {
  it('takes every job once, on or off, with a whole-number cap or none', () => {
    const input = allOn();
    input.brand_facts = { enabled: false, monthlyCap: null };
    input.action_center = { enabled: true, monthlyCap: 150 };
    input.demand_analysis = { enabled: true, monthlyCap: 0 };
    expect(parseAutomationSettings(input)).toEqual(input);
  });

  it('refuses an unknown or missing job', () => {
    const missing: Record<string, unknown> = { ...allOn() };
    delete missing.brand_facts;
    expect(parseAutomationSettings(missing)).toBeNull();
    expect(parseAutomationSettings({ ...allOn(), other: { enabled: false } })).toBeNull();
    // Sentiment has a switch and no cap.
    expect(
      parseAutomationSettings({ ...allOn(), sentiment: { enabled: true, monthlyCap: 5 } }),
    ).toBeNull();
    const renamed: Record<string, unknown> = { ...missing, other: missing.action_center };
    expect(parseAutomationSettings(renamed)).toBeNull();
  });

  it('refuses a cap that is not a whole number from 0 to the most, and a switch that is not a boolean', () => {
    for (const monthlyCap of [-1, 2.5, MAX_MONTHLY_CAP + 1, '300', Number.NaN]) {
      const input: Record<string, unknown> = {
        ...allOn(),
        action_center: { enabled: true, monthlyCap },
      };
      expect(parseAutomationSettings(input)).toBeNull();
    }
    const input: Record<string, unknown> = {
      ...allOn(),
      action_center: { enabled: 'yes', monthlyCap: null },
    };
    expect(parseAutomationSettings(input)).toBeNull();
    expect(parseAutomationSettings(null)).toBeNull();
    expect(parseAutomationSettings([])).toBeNull();
  });
});

describe('settingsFromStored and storedFromSettings', () => {
  it('reads a missing entry as on with no cap, and stores only the jobs set otherwise', () => {
    const settings = settingsFromStored({
      action_center: { enabled: true, monthly_cap: 150 },
      brand_facts: { enabled: false, monthly_cap: null },
      demand_analysis: { enabled: true, monthly_cap: 'lots' },
    });
    expect(settings.content_opportunities).toEqual({ enabled: true, monthlyCap: null });
    expect(settings.demand_analysis).toEqual({ enabled: true, monthlyCap: null });
    expect(storedFromSettings(settings)).toEqual({
      action_center: { enabled: true, monthly_cap: 150 },
      brand_facts: { enabled: false, monthly_cap: null },
    });
    expect(storedFromSettings(settingsFromStored(null))).toEqual({});
  });
});

describe('capFromInput', () => {
  it('reads empty as no cap, digits as the cap, anything else as not a cap', () => {
    expect(capFromInput('')).toBeNull();
    expect(capFromInput('  ')).toBeNull();
    expect(capFromInput(' 300 ')).toBe(300);
    expect(capFromInput('0')).toBe(0);
    expect(capFromInput('2.5')).toBeUndefined();
    expect(capFromInput('-1')).toBeUndefined();
    expect(capFromInput('1e3')).toBeUndefined();
    expect(capFromInput(String(MAX_MONTHLY_CAP + 1))).toBeUndefined();
  });
});
