import { describe, expect, it } from 'vitest';
import { proofHint, proofLine, proofOf, proofTagOf } from './proof';
import type { ShipRowInput } from './report';

/**
 * An action's proof (Proof Engine PR 3): the card's one sentence, the hint
 * under it and the list's tag, each from what the nightly job measured.
 */

const prompts = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ type: 'prompt', id: `p${i}`, label: `P${i}` }));

const ship = (measurement: Record<string, unknown> | null): ShipRowInput => ({
  key: 's1',
  title: 'Pricing page',
  kind: 'manual',
  source: 'action_center',
  shipped_at: '2026-12-01T12:00:00.000Z',
  shipped_by: 'u1',
  execution_mode: 'manual',
  url: null,
  actionNo: 7,
  measurement,
});

const verdict = (over: Record<string, unknown> = {}) => ({
  targets: prompts(6),
  outcome: 'improved',
  confidence: 'medium',
  checkpoint: 'd14',
  metrics: [
    {
      metric: 'visibility',
      before: 18,
      after: 26,
      control_before: 21,
      control_after: 23,
      effect: 6.2,
      interval_low: 3.1,
      interval_high: 9,
      control_prompts: 34,
    },
  ],
  checkpoints_json: [],
  ...over,
});

describe('proofOf', () => {
  it('keeps the latest checkpoint’s interval and control prompts', () => {
    const proof = proofOf(ship(verdict()));
    expect(proof.interval).toEqual({ low: 3.1, high: 9 });
    expect(proof.controlPrompts).toBe(34);
    expect(proof.row.targetPrompts).toBe(6);
    expect(proof.row.effect).toBe(6.2);
  });

  it('gives day 7, a direction only, no interval, and nothing before it', () => {
    expect(
      proofOf(ship(verdict({ outcome: 'pending', confidence: null, checkpoint: 'd7' }))).interval,
    ).toBeNull();
    const before = proofOf(ship({ targets: prompts(4), outcome: 'pending', checkpoint: null }));
    expect(before.interval).toBeNull();
    expect(before.controlPrompts).toBeNull();
  });
});

describe('proofLine', () => {
  it('says how many points it moved, up or down, and on which metric', () => {
    expect(proofLine(proofOf(ship(verdict())).row)).toEqual({
      key: 'improved',
      points: 6.2,
      metric: 'visibility',
    });
    const down = verdict({ outcome: 'declined' });
    (down.metrics as Record<string, unknown>[])[0] = {
      ...(down.metrics as Record<string, unknown>[])[0],
      metric: 'citations',
      effect: -4,
    };
    expect(proofLine(proofOf(ship(down)).row)).toEqual({
      key: 'declined',
      points: 4,
      metric: 'citations',
    });
    expect(proofLine(proofOf(ship(verdict({ outcome: 'no_meaningful_change' }))).row)).toEqual({
      key: 'flat',
      metric: 'visibility',
    });
  });

  it('says when the direction and the verdict come while it is Pending', () => {
    expect(proofLine(proofOf(ship({ targets: prompts(4), outcome: 'pending' })).row)).toEqual({
      key: 'waiting',
      earlyOn: '2026-12-08',
      verdictOn: '2026-12-15',
    });
    const early = verdict({ outcome: 'pending', confidence: null, checkpoint: 'd7' });
    (early.metrics as Record<string, unknown>[])[0].direction = 'up';
    expect(proofLine(proofOf(ship(early)).row)).toEqual({
      key: 'early',
      direction: 'up',
      verdictOn: '2026-12-15',
    });
  });

  it('gives a Not measurable change’s reason', () => {
    const row = proofOf(
      ship({
        targets: prompts(2),
        outcome: 'not_measurable',
        checkpoint: 'd14',
        not_measurable_reason: 'too_few_prompts',
      }),
    ).row;
    expect(proofLine(row)).toEqual({ key: 'notMeasurable', reason: 'too_few_prompts' });
  });
});

describe('proofHint', () => {
  const notMeasurable = (reason: string, n = 2) =>
    proofOf(
      ship({
        targets: prompts(n),
        outcome: 'not_measurable',
        checkpoint: 'd14',
        not_measurable_reason: reason,
      }),
    ).row;

  it('asks for the prompts a verdict lacks', () => {
    expect(proofHint(notMeasurable('too_few_prompts'))).toEqual({
      key: 'morePrompts',
      needed: 3,
      count: 1,
    });
    expect(proofHint(notMeasurable('no_targets', 0))).toEqual({
      key: 'morePrompts',
      needed: 3,
      count: 3,
    });
  });

  it('says how to fix the reasons a person can fix, and nothing for the others', () => {
    expect(proofHint(notMeasurable('overlapping_change', 6))).toEqual({
      key: 'fix',
      reason: 'overlapping_change',
    });
    expect(proofHint(notMeasurable('plan_inactive', 6))).toBeNull();
  });

  it('says what High confidence needs, until it has it', () => {
    expect(proofHint(proofOf(ship(verdict())).row)).toEqual({ key: 'highNeeds', needed: 10 });
    expect(
      proofHint(proofOf(ship(verdict({ confidence: 'high', targets: prompts(12) }))).row),
    ).toBeNull();
    expect(proofHint(proofOf(ship({ targets: prompts(4), outcome: 'pending' })).row)).toBeNull();
  });
});

describe('proofTagOf', () => {
  it('tags a Medium or High Improved as Proven, with its effect', () => {
    expect(proofTagOf(verdict())).toEqual({ kind: 'proven', effect: 6.2 });
    expect(proofTagOf(verdict({ confidence: 'high' }))).toEqual({ kind: 'proven', effect: 6.2 });
  });

  it('tags Pending as Measuring, and nothing else', () => {
    expect(proofTagOf({ outcome: 'pending' })).toEqual({ kind: 'measuring' });
    expect(proofTagOf(verdict({ confidence: 'low' }))).toBeNull();
    expect(proofTagOf(verdict({ outcome: 'declined' }))).toBeNull();
    expect(proofTagOf(verdict({ outcome: 'not_measurable' }))).toBeNull();
    expect(proofTagOf(null)).toBeNull();
  });
});
