import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KPI_PINS,
  KPI_KEYS,
  MAX_KPI_PINS,
  normalizeKpiPins,
  placeTrackedAnswers,
  toggleKpiPin,
  unpinnedKpis,
  kpiRail,
} from './insights-kpi-pins';

describe('the pinned metric cards', () => {
  it('start with five of the twelve cards: Tracked prompts, then its AI answers', () => {
    expect(KPI_KEYS).toHaveLength(12);
    expect(DEFAULT_KPI_PINS).toEqual([
      'trackedPrompts',
      'trackedAnswers',
      'visibility',
      'mentions',
      'citations',
    ]);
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
      pins: ['trackedAnswers', 'visibility', 'mentions', 'citations', 'citationRate'],
      key: 'citationRate',
      replaced: 'trackedPrompts',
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
      'netSentiment',
      'coverage',
      'shareOfVoice',
      'avgPosition',
      'citationRate',
      'firstPlace',
      'citationShare',
    ]);
  });

  /**
   * A row pinned before Tracked AI answers existed (owner, 14 Dec 2026):
   * the card goes right after Tracked prompts, not at the end, where
   * pinning it would have moved Tracked prompts itself down.
   */
  it('place Tracked AI answers right after Tracked prompts in a row pinned before it', () => {
    expect(
      placeTrackedAnswers([
        'trackedPrompts',
        'visibility',
        'mentions',
        'citations',
        'netSentiment',
      ]),
    ).toEqual(['trackedPrompts', 'trackedAnswers', 'visibility', 'mentions', 'citations']);
    expect(placeTrackedAnswers(['visibility', 'trackedPrompts'])).toEqual([
      'visibility',
      'trackedPrompts',
      'trackedAnswers',
    ]);
    // Nothing to place: no Tracked prompts in the row, or the card already in it.
    expect(placeTrackedAnswers(['visibility', 'mentions'])).toBeNull();
    expect(placeTrackedAnswers(['trackedAnswers', 'trackedPrompts'])).toBeNull();
  });
});

describe('the rail (owner, 21 Dec 2026)', () => {
  it('shows every card: the five defaults, the rates, and Net sentiment last', () => {
    expect(
      kpiRail(['trackedPrompts', 'trackedAnswers', 'visibility', 'mentions', 'citations']),
    ).toEqual([
      'trackedPrompts',
      'trackedAnswers',
      'visibility',
      'mentions',
      'citations',
      'shareOfVoice',
      'avgPosition',
      'coverage',
      'citationRate',
      'citationShare',
      'firstPlace',
      'netSentiment',
    ]);
  });

  it('puts the pinned cards first, but never Net sentiment', () => {
    const rail = kpiRail(['netSentiment', 'coverage', 'visibility']);
    expect(rail.slice(0, 2)).toEqual(['coverage', 'visibility']);
    expect(rail.at(-1)).toBe('netSentiment');
    expect([...rail].sort()).toEqual([...KPI_KEYS].sort());
  });
});
