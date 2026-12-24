import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { firstProof, readProvenWeek } = await import('./proven-week.js');

const SINCE = '2026-11-16T07:00:00.000Z';
const UNTIL = '2026-11-23T07:00:00.000Z';

const entry = (checkpoint, outcome, confidence, measuredAt, extra = {}) => ({
  checkpoint,
  outcome,
  confidence,
  metric: 'visibility',
  effect: 5,
  interval_low: 2,
  interval_high: 8,
  measured_at: measuredAt,
  ...extra,
});

/** A ship event with its measurement, as the embed returns it. */
const ship = (title, entries, actionId = null) => ({
  title,
  action_id: actionId,
  impact_measurements: { outcome: 'improved', confidence: 'high', checkpoints_json: entries },
});

/** A stand-in for the one query: records the filters and answers with `rows`. */
function dbWith(rows, error = null) {
  const asked = [];
  const chain = {
    select: (columns) => (asked.push(['select', columns]), chain),
    eq: (column, value) => (asked.push(['eq', column, value]), chain),
    in: (column, values) => (asked.push(['in', column, values]), chain),
    gte: (column, value) => (asked.push(['gte', column, value]), chain),
    limit: (n) => (asked.push(['limit', n]), chain),
    then: (resolve) => resolve({ data: error ? null : rows, error }),
  };
  return { asked, from: (table) => (asked.push(['from', table]), chain) };
}

describe('firstProof', () => {
  it('takes the first Improved verdict with Medium or High confidence', () => {
    const entries = [
      entry('d7', 'pending', null, '2026-11-10T08:00:00Z'),
      entry('d14', 'improved', 'low', '2026-11-17T08:00:00Z'),
      entry('d30', 'improved', 'medium', '2026-12-03T08:00:00Z', { effect: 4 }),
      entry('d90', 'improved', 'high', '2027-02-02T08:00:00Z', { effect: 7 }),
    ];
    expect(firstProof(entries)).toMatchObject({ checkpoint: 'd30', effect: 4 });
  });

  it('is null without one, or without entries', () => {
    expect(firstProof([entry('d14', 'declined', 'high', SINCE)])).toBeNull();
    expect(firstProof([entry('d14', 'improved', 'high', SINCE, { effect: null })])).toBeNull();
    expect(firstProof(null)).toBeNull();
    expect(firstProof('[]')).toBeNull();
  });
});

describe('readProvenWeek', () => {
  it('counts the changes first proven in the week and names the largest', async () => {
    const db = dbWith([
      ship('Pricing FAQ', [entry('d14', 'improved', 'high', '2026-11-18T08:00:00Z')], 'a1'),
      ship(
        'Comparison page',
        [
          entry('d14', 'improved', 'medium', '2026-11-20T08:00:00Z', {
            metric: 'citations',
            effect: 9.4,
            interval_low: null,
          }),
        ],
        'a2',
      ),
      // Proven the week before, and only measured again (day 30) this week: not this week's news.
      ship('Old guide', [
        entry('d14', 'improved', 'high', '2026-11-04T08:00:00Z', { effect: 20 }),
        entry('d30', 'improved', 'high', '2026-11-19T08:00:00Z', { effect: 20 }),
      ]),
    ]);
    expect(await readProvenWeek('b1', SINCE, UNTIL, db)).toEqual({
      count: 2,
      title: 'Comparison page',
      actionId: 'a2',
      metric: 'citations',
      effect: 9.4,
      low: null,
      high: 8,
    });
    // The brand's Improved, Medium or High measurements measured since the week began.
    expect(db.asked).toEqual([
      ['from', 'ship_events'],
      [
        'select',
        'title, action_id, impact_measurements!inner(outcome, confidence, checkpoints_json, measured_at)',
      ],
      ['eq', 'brand_id', 'b1'],
      ['eq', 'impact_measurements.outcome', 'improved'],
      ['in', 'impact_measurements.confidence', ['medium', 'high']],
      ['gte', 'impact_measurements.measured_at', SINCE],
      ['limit', 50],
    ]);
  });

  it('is null for a week with nothing proven, and leaves out a proof after it', async () => {
    expect(await readProvenWeek('b1', SINCE, UNTIL, dbWith([]))).toBeNull();
    const later = dbWith([
      ship('Next week', [entry('d14', 'improved', 'high', '2026-11-24T08:00:00Z')]),
    ]);
    expect(await readProvenWeek('b1', SINCE, UNTIL, later)).toBeNull();
  });

  it('throws when the read fails, so the summary leaves the line out', async () => {
    const db = dbWith(null, { message: 'canceling statement' });
    await expect(readProvenWeek('b1', SINCE, UNTIL, db)).rejects.toThrow(
      'proven changes: canceling statement',
    );
  });
});
