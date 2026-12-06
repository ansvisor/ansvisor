import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KPI_PINS,
  KPI_KEYS,
  MAX_KPI_PINS,
  normalizeKpiPins,
  toggleKpiPin,
  unpinnedKpis,
} from './insights-kpi-pins';

describe('the pinned metric cards', () => {
  it('start with five of the eleven cards', () => {
    expect(KPI_KEYS).toHaveLength(11);
    expect(DEFAULT_KPI_PINS).toHaveLength(MAX_KPI_PINS);
  });

  it('keep only known cards from what was saved, each once and at most five', () => {
    expect(normalizeKpiPins(['coverage', 'nope', 'coverage', 'mentions'])).toEqual([
      'coverage',
      'mentions',
    ]);
    expect(normalizeKpiPins([...KPI_KEYS])).toEqual(KPI_KEYS.slice(0, 5));
    expect(normalizeKpiPins([])).toBeNull();
    expect(normalizeKpiPins(null)).toBeNull();
    expect(normalizeKpiPins('coverage')).toBeNull();
  });

  it('add a pin at the end of the row', () => {
    expect(toggleKpiPin(['visibility'], 'coverage')).toEqual({
      kind: 'pinned',
      pins: ['visibility', 'coverage'],
      key: 'coverage',
      replaced: null,
    });
  });

  it('move the oldest pin down when a sixth is pinned', () => {
    const change = toggleKpiPin(DEFAULT_KPI_PINS, 'citationRate');
    expect(change).toEqual({
      kind: 'pinned',
      pins: ['coverage', 'mentions', 'citations', 'netSentiment', 'citationRate'],
      key: 'citationRate',
      replaced: 'visibility',
    });
  });

  it('take a pin out, but never the last one', () => {
    expect(toggleKpiPin(['visibility', 'coverage'], 'visibility')).toEqual({
      kind: 'unpinned',
      pins: ['coverage'],
      key: 'visibility',
    });
    expect(toggleKpiPin(['coverage'], 'coverage').kind).toBe('kept');
  });

  it('list the rest in their usual order', () => {
    expect(unpinnedKpis(DEFAULT_KPI_PINS)).toEqual([
      'trackedPrompts',
      'shareOfVoice',
      'avgPosition',
      'citationRate',
      'firstPlace',
      'citationShare',
    ]);
  });
});
