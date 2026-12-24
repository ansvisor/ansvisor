import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CHANGE_ALERTS,
  parseChangeThreshold,
  parseMinAnswers,
  rowFromSettings,
  settingsFromRow,
  validSettings,
} from './change-alerts';

describe('parseChangeThreshold', () => {
  it('takes a number above 0 with one decimal at most, up to the metric’s largest', () => {
    expect(parseChangeThreshold('visibility', '10')).toBe(10);
    expect(parseChangeThreshold('visibility', ' 7.5 ')).toBe(7.5);
    expect(parseChangeThreshold('visibility', 100)).toBe(100);
    expect(parseChangeThreshold('average_position', '1.5')).toBe(1.5);
  });

  it('gives null for empty, the metric off', () => {
    expect(parseChangeThreshold('visibility', '')).toBeNull();
    expect(parseChangeThreshold('visibility', null)).toBeNull();
  });

  it('refuses 0, too large, two decimals and words', () => {
    expect(parseChangeThreshold('visibility', '0')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '101')).toBeUndefined();
    expect(parseChangeThreshold('average_position', '21')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '2.55')).toBeUndefined();
    expect(parseChangeThreshold('visibility', 'ten')).toBeUndefined();
    expect(parseChangeThreshold('visibility', '-3')).toBeUndefined();
  });
});

describe('parseMinAnswers', () => {
  it('takes a whole number from 10 to 100,000', () => {
    expect(parseMinAnswers('30')).toBe(30);
    expect(parseMinAnswers(10)).toBe(10);
    expect(parseMinAnswers('9')).toBeUndefined();
    expect(parseMinAnswers('100001')).toBeUndefined();
    expect(parseMinAnswers('30.5')).toBeUndefined();
    expect(parseMinAnswers('')).toBeUndefined();
  });
});

describe('validSettings', () => {
  it('keeps valid settings, a metric turned off included', () => {
    const settings = {
      ...DEFAULT_CHANGE_ALERTS,
      thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, citation_share: null },
    };
    expect(validSettings(settings)).toEqual(settings);
  });

  it('refuses a bad threshold, bad answers or a missing switch', () => {
    const bad = (patch: object) => validSettings({ ...DEFAULT_CHANGE_ALERTS, ...patch });
    expect(
      bad({ thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, visibility: 0 } }),
    ).toBeUndefined();
    expect(bad({ minAnswers: 5 })).toBeUndefined();
    expect(bad({ enabled: 'yes' })).toBeUndefined();
    expect(validSettings(null)).toBeUndefined();
  });
});

describe('rows', () => {
  it('gives the defaults with no row, and round-trips a saved one', () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_CHANGE_ALERTS);
    const settings = {
      enabled: false,
      competitors: false,
      minAnswers: 50,
      thresholds: { ...DEFAULT_CHANGE_ALERTS.thresholds, average_position: null, visibility: 7.5 },
    };
    const row = rowFromSettings(settings);
    expect(row).toMatchObject({
      enabled: false,
      competitors: false,
      min_answers: 50,
      visibility_points: 7.5,
      position_places: null,
      share_of_voice_points: 5,
    });
    expect(settingsFromRow(row)).toEqual(settings);
  });

  it('reads numeric columns sent as text', () => {
    const row = { ...rowFromSettings(DEFAULT_CHANGE_ALERTS), visibility_points: '12.5' };
    expect(settingsFromRow(row as never).thresholds.visibility).toBe(12.5);
  });
});
