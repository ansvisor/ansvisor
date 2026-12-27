import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MIN_PAIRS,
  changeAlertPayload,
  dayToCheck,
  daysBefore,
  detectChanges,
  metricValue,
  newChanges,
} from './change-alerts.js';

const RIVAL = '11111111-1111-1111-1111-111111111111';
const OTHER = '22222222-2222-2222-2222-222222222222';

/** A change_alert_sums row; every count scales with `answers`. */
function row(subject, platform, window, over = {}) {
  return {
    subject,
    platform,
    time_window: window,
    answers: 100,
    mention_answers: 50,
    citation_answers: 20,
    sum_inv_position: 25,
    position_count: 50,
    total_mentions: 50,
    total_citations: 20,
    negative_count: 5,
    sum_position: 100,
    citation_links: 200,
    complete: true,
    pairs: 20,
    ...over,
  };
}

/** The four windows of a subject on a platform, the 3- and 7-day ones overridden. */
function steady(subject, platform, { three = {}, seven = {}, base = {} } = {}) {
  return [
    row(subject, platform, '3d', { ...base, ...three }),
    row(subject, platform, '7d', { ...base, ...seven }),
    row(subject, platform, 'base_3d', base),
    row(subject, platform, 'base_7d', base),
  ];
}

const settings = { ...DEFAULT_SETTINGS };
const competitors = new Map([[RIVAL, 'Rival X']]);

describe('metricValue', () => {
  const ctx = { allMentions: 100, minAnswers: 30, sentiment: true };

  it('works out each metric the way the app shows it', () => {
    const r = row('brand', 'chatgpt', '3d');
    // 100 × (0.6 × 0.5 + 0.25 × 0.2 + 0.15 × 0.5 × 50/70)
    expect(metricValue('visibility', r, ctx)).toEqual({ value: 40.4, sample: 100 });
    expect(metricValue('share_of_voice', r, ctx)).toEqual({ value: 50, sample: 100 });
    expect(metricValue('negative_sentiment', r, ctx)).toEqual({ value: 10, sample: 50 });
    expect(metricValue('average_position', r, ctx)).toEqual({ value: 2, sample: 50 });
    expect(metricValue('citation_share', r, ctx)).toEqual({ value: 10, sample: 100 });
  });

  it('says nothing on too few answers', () => {
    expect(metricValue('visibility', row('brand', 'x', '3d', { answers: 29 }), ctx)).toBeNull();
    expect(
      metricValue('negative_sentiment', row('brand', 'x', '3d', { mention_answers: 10 }), ctx),
    ).toBeNull();
    expect(
      metricValue('average_position', row('brand', 'x', '3d', { position_count: 3 }), ctx),
    ).toBeNull();
  });

  it('says nothing on too few pairs asked in both periods, however many answers', () => {
    expect(MIN_PAIRS).toBe(10);
    expect(metricValue('visibility', row('brand', 'x', '3d', { pairs: 9 }), ctx)).toBeNull();
    expect(metricValue('visibility', row('brand', 'x', '3d', { pairs: 10 }), ctx)).not.toBeNull();
  });

  it('skips sentiment when the brand has it off, and columns not yet written', () => {
    const r = row('brand', 'x', '3d');
    expect(metricValue('negative_sentiment', r, { ...ctx, sentiment: false })).toBeNull();
    const old = row('brand', 'x', '3d', { complete: false, sum_position: null });
    expect(metricValue('negative_sentiment', old, ctx)).toBeNull();
    expect(metricValue('citation_share', old, ctx)).toBeNull();
    expect(metricValue('average_position', old, ctx)).toBeNull();
  });
});

describe('detectChanges', () => {
  it('tells a sharp drop in the brand’s visibility on a platform', () => {
    const sums = [
      ...steady('brand', 'gemini', { three: { mention_answers: 20, position_count: 20 } }),
      ...steady('brand', 'chatgpt'),
    ];
    const changes = detectChanges({ sums, settings, competitors });
    const visibility = changes.filter((c) => c.metric === 'visibility');
    expect(visibility).toHaveLength(1);
    expect(visibility[0]).toMatchObject({
      platform: 'gemini',
      competitorId: null,
      window: '3d',
      baseline: 40.4,
    });
    expect(visibility[0].change).toBeLessThanOrEqual(-10);
  });

  it('tells nothing on a platform with too few pairs left, for the brand or a rival', () => {
    const three = { mention_answers: 5, position_count: 5, total_mentions: 5 };
    const sums = (pairs) => [
      ...steady('brand', 'gemini', { base: { pairs }, three }),
      ...steady(RIVAL, 'gemini', { base: { pairs }, three }),
    ];
    expect(detectChanges({ sums: sums(MIN_PAIRS), settings, competitors })).not.toEqual([]);
    expect(detectChanges({ sums: sums(MIN_PAIRS - 1), settings, competitors })).toEqual([]);
  });

  it('keeps nothing under the threshold', () => {
    const sums = steady('brand', 'gemini', { three: { mention_answers: 45 } });
    expect(detectChanges({ sums, settings, competitors })).toEqual([]);
  });

  it('tells a tracked rival’s jump, not an untracked one’s', () => {
    const sums = [
      ...steady('brand', 'gemini'),
      ...steady(RIVAL, 'gemini', {
        base: { total_mentions: 10, mention_answers: 10, citation_answers: 0, total_citations: 0 },
        three: { total_mentions: 60, mention_answers: 60 },
      }),
      ...steady(OTHER, 'gemini', { three: { total_mentions: 90, mention_answers: 90 } }),
    ];
    const rival = detectChanges({ sums, settings, competitors }).filter(
      (c) => c.competitorId === RIVAL,
    );
    expect(rival.map((c) => c.metric).sort()).toEqual(['share_of_voice', 'visibility']);
    expect(rival.find((c) => c.metric === 'visibility').change).toBeGreaterThan(10);
    expect(
      detectChanges({ sums, settings, competitors }).some((c) => c.competitorId === OTHER),
    ).toBe(false);
  });

  it('measures a rival’s citation share against every link the brand’s answers cite', () => {
    const sums = [
      ...steady('brand', 'chatgpt'),
      ...steady(RIVAL, 'chatgpt', {
        base: { citation_links: null, total_citations: 10 },
        three: { total_citations: 40 },
      }),
    ];
    const [change] = detectChanges({ sums, settings, competitors }).filter(
      (c) => c.competitorId === RIVAL,
    );
    // 10 of 200 links (5%) → 40 of 200 (20%).
    expect(change).toMatchObject({
      metric: 'citation_share',
      baseline: 5,
      current: 20,
      change: 15,
    });
  });

  it('leaves rivals out when the brand turned them off', () => {
    const sums = [
      ...steady('brand', 'gemini'),
      ...steady(RIVAL, 'gemini', { three: { mention_answers: 100, total_mentions: 100 } }),
    ];
    const changes = detectChanges({
      sums,
      settings: { ...settings, competitors: false },
      competitors,
    });
    expect(changes.some((c) => c.competitorId)).toBe(false);
  });

  it('tells nothing for a metric turned off, or a brand turned off', () => {
    const sums = steady('brand', 'gemini', { three: { negative_count: 30 } });
    expect(detectChanges({ sums, settings, competitors }).map((c) => c.metric)).toEqual([
      'negative_sentiment',
    ]);
    expect(
      detectChanges({
        sums,
        settings: { ...settings, negative_sentiment_points: null },
        competitors,
      }),
    ).toEqual([]);
    expect(detectChanges({ sums, settings: { ...settings, enabled: false }, competitors })).toEqual(
      [],
    );
    expect(detectChanges({ sums, settings, competitors, sentiment: false })).toEqual([]);
  });

  it('tells a worse average position, in places', () => {
    const sums = steady('brand', 'chatgpt', { seven: { sum_position: 175 } });
    expect(detectChanges({ sums, settings, competitors })).toEqual([
      expect.objectContaining({
        metric: 'average_position',
        window: '7d',
        current: 3.5,
        baseline: 2,
        change: 1.5,
      }),
    ]);
  });

  it('keeps the larger move of the three days and the seven', () => {
    const sums = steady('brand', 'chatgpt', {
      three: { negative_count: 12 },
      seven: { negative_count: 20 },
    });
    const [change] = detectChanges({ sums, settings, competitors });
    expect(change).toMatchObject({ metric: 'negative_sentiment', window: '7d', change: 30 });
  });

  it('compares only on enough answers, the brand’s own minimum', () => {
    const sums = steady('brand', 'chatgpt', {
      base: { answers: 40 },
      three: { negative_count: 20 },
    });
    expect(detectChanges({ sums, settings, competitors })).not.toEqual([]);
    expect(
      detectChanges({ sums, settings: { ...settings, min_answers: 60 }, competitors }),
    ).toEqual([]);
  });
});

describe('newChanges', () => {
  const change = {
    platform: 'gemini',
    competitorId: null,
    metric: 'visibility',
    change: -12,
  };

  it('does not tell the same move again within the cooldown', () => {
    const recent = [
      {
        day: '2026-12-20',
        platform: 'gemini',
        competitor_id: null,
        metric: 'visibility',
        change: -11,
      },
    ];
    expect(newChanges([change], recent, '2026-12-24')).toEqual([]);
  });

  it('tells a move the other way, or one older than the cooldown', () => {
    const up = [
      {
        day: '2026-12-20',
        platform: 'gemini',
        competitor_id: null,
        metric: 'visibility',
        change: 11,
      },
    ];
    expect(newChanges([change], up, '2026-12-24')).toEqual([change]);
    const old = [
      {
        day: '2026-12-17',
        platform: 'gemini',
        competitor_id: null,
        metric: 'visibility',
        change: -11,
      },
    ];
    expect(newChanges([change], old, '2026-12-24')).toEqual([change]);
  });
});

describe('dayToCheck', () => {
  it('takes today once it is in, else yesterday', () => {
    expect(dayToCheck({ today: '2026-12-24', lastChecked: null, ready: () => true })).toBe(
      '2026-12-24',
    );
    expect(
      dayToCheck({
        today: '2026-12-24',
        lastChecked: '2026-12-22',
        ready: (d) => d === '2026-12-23',
      }),
    ).toBe('2026-12-23');
  });

  it('checks a day once, and never one before the last checked', () => {
    expect(dayToCheck({ today: '2026-12-24', lastChecked: '2026-12-24', ready: () => true })).toBe(
      null,
    );
    expect(
      dayToCheck({
        today: '2026-12-24',
        lastChecked: '2026-12-23',
        ready: (d) => d === '2026-12-23',
      }),
    ).toBe(null);
  });
});

describe('daysBefore', () => {
  it('crosses month ends', () => {
    expect(daysBefore('2026-12-01', 1)).toBe('2026-11-30');
  });
});

describe('changeAlertPayload', () => {
  it('names each subject and carries the numbers', () => {
    const payload = changeAlertPayload(
      { id: 'b1', name: 'Brand' },
      '2026-12-24',
      [
        {
          platform: 'gemini',
          competitorId: RIVAL,
          metric: 'visibility',
          window: '3d',
          current: 52.1,
          baseline: 40,
          change: 12.1,
          currentAnswers: 300,
          baselineAnswers: 8400,
        },
      ],
      competitors,
    );
    expect(payload).toEqual({
      event: 'change_alert.detected',
      brand: { id: 'b1', name: 'Brand' },
      day: '2026-12-24',
      changes: [
        {
          subject: { type: 'competitor', id: RIVAL, name: 'Rival X' },
          platform: 'gemini',
          metric: 'visibility',
          window: '3d',
          current: 52.1,
          baseline: 40,
          change: 12.1,
          current_answers: 300,
          baseline_answers: 8400,
        },
      ],
    });
  });
});
