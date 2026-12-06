import { describe, expect, it } from 'vitest';
import type { InsightsData, InsightsSectionsData } from '@/lib/actions/tracking';
import type { SamePromptComparison, SamePromptTotals } from '@/lib/insights-same-prompts';
import { autoRetryDelay, mergeInsightsSections } from './insights-sections';

/**
 * Overview's second read of its failed sections: only those are read, they
 * are put in beside what had worked, and the changes stay measured on Same
 * prompts.
 */

function totals(over: Partial<SamePromptTotals> = {}): SamePromptTotals {
  return {
    answers: 100,
    mention_answers: 40,
    citation_answers: 20,
    position_factor: 0.5,
    total_mentions: 60,
    total_citations: 30,
    positive_count: 20,
    mentioning_answers: 40,
    negative_count: 5,
    sum_position: 80,
    position_count: 40,
    first_place_answers: 10,
    citation_links: 200,
    visible_prompts: 30,
    competitor_mentions: 60,
    by_competitor: [],
    ...over,
  };
}

const same: SamePromptComparison = {
  samePrompts: 50,
  newPrompts: 3,
  droppedPrompts: 1,
  rankComplete: true,
  cur: totals(),
  prev: totals({ total_mentions: 40, mention_answers: 30, competitor_mentions: 80 }),
};

function insights(over: Partial<InsightsData> = {}): InsightsData {
  return {
    summary: {
      totalResults: 120,
      mentionsChange: 5,
      citationsChange: null,
      sentimentChange: null,
      netSentimentChange: null,
      avgPositionChange: null,
      citationRateChange: null,
    } as unknown as InsightsData['summary'],
    competitors: { brands: [], providerRows: [] },
    sov: { overallSov: 40, overallSovChange: 2, byPlatform: [], trend: [] },
    trackedPrompts: { activeInPeriod: 12, quotaUsed: 12, quotaLimit: 50 } as never,
    hasAnyData: true,
    trend: null,
    comparison: null,
    coverage: null,
    kpiSeries: null,
    platformChanges: null,
    platforms: null,
    whyChanged: null,
    trendMarkers: null,
    topicCompetitors: null,
    failedSections: [],
    trackingWindow: null,
    ...over,
  };
}

function read(over: Partial<InsightsSectionsData> = {}): InsightsSectionsData {
  return {
    sections: {},
    samePromptComparison: null,
    failedSections: [],
    trackingWindow: null,
    ...over,
  };
}

const trend = (change: number | null) =>
  ({ points: [{}], summary: { rate: 40, change } }) as unknown as InsightsData['trend'];

describe('autoRetryDelay', () => {
  it('is 2 to 3.5 seconds', () => {
    expect(autoRetryDelay(() => 0)).toBe(2_000);
    expect(autoRetryDelay(() => 0.5)).toBe(2_750);
    expect(autoRetryDelay(() => 0.999_999)).toBe(3_500);
    for (let i = 0; i < 50; i++) {
      const ms = autoRetryDelay();
      expect(ms).toBeGreaterThanOrEqual(2_000);
      expect(ms).toBeLessThanOrEqual(3_500);
    }
  });
});

describe('mergeInsightsSections', () => {
  it('puts in the sections that worked and keeps the rest as they were', () => {
    const previous = insights({
      failedSections: ['trend', 'coverage'],
      platforms: [{ name: 'ChatGPT' }] as never,
    });
    const merged = mergeInsightsSections(
      previous,
      ['trend', 'coverage'],
      read({ sections: { trend: trend(3) }, failedSections: ['coverage'] }),
      { samePrompts: false },
    );
    expect(merged.trend).toEqual(trend(3));
    expect(merged.coverage).toBeNull();
    expect(merged.failedSections).toEqual(['coverage']);
    expect(merged.platforms).toBe(previous.platforms);
    expect(merged.summary).toBe(previous.summary);
  });

  it('keeps a section that failed but wasn’t asked for failed', () => {
    const merged = mergeInsightsSections(
      insights({ failedSections: ['trend', 'kpiSeries'] }),
      ['trend'],
      read({ sections: { trend: trend(1) } }),
      { samePrompts: false },
    );
    expect(merged.failedSections).toEqual(['kpiSeries']);
  });

  it('measures a section read again on Same prompts with the comparison the page holds', () => {
    const merged = mergeInsightsSections(
      insights({ failedSections: ['trend'], samePromptComparison: same }),
      ['trend'],
      // Measured on all prompts when read by itself.
      read({ sections: { trend: trend(9) } }),
      { samePrompts: true },
    );
    expect(merged.trend!.summary.change).not.toBe(9);
    expect(merged.comparison).toMatchObject({ basis: 'same', samePrompts: 50 });
  });

  it('re-measures the changes on screen once the comparison itself is read again', () => {
    const previous = insights({ failedSections: ['comparison'], trend: trend(9) });
    const merged = mergeInsightsSections(
      previous,
      ['comparison'],
      read({
        sections: {
          comparison: { basis: 'same', samePrompts: 50, newPrompts: 3, droppedPrompts: 1 },
        },
        samePromptComparison: same,
      }),
      { samePrompts: true },
    );
    expect(merged.failedSections).toEqual([]);
    expect(merged.samePromptComparison).toBe(same);
    expect(merged.trend!.summary.change).not.toBe(9);
    expect(merged.summary.mentionsChange).toBe(50);
  });

  it('leaves the changes as they are without a comparison to use', () => {
    const merged = mergeInsightsSections(
      insights({ failedSections: ['trend'] }),
      ['trend'],
      read({ sections: { trend: trend(9) } }),
      { samePrompts: true },
    );
    expect(merged.trend!.summary.change).toBe(9);
    expect(merged.summary.mentionsChange).toBe(5);
  });
});
