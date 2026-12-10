/**
 * An action's proof (Proof Engine PR 3): what the impact ledger measured on
 * the change it shipped, as the action drawer's Proof card, the Actions
 * list's tag and Today read it. Pure: lib/actions/action-center.ts reads the
 * ship event and its measurement; every outcome, effect, interval and
 * confidence here is the nightly job's (server/src/lib/impact-ledger), and
 * each sentence the card says is a template over them, never a model's.
 */

import { VERDICT_TARGET_PROMPTS } from '@/lib/action-center/went-live';
import {
  checkpointDue,
  impactRow,
  type ImpactOutcome,
  type ImpactRow,
  type ShipRowInput,
} from '@/lib/impact/report';

/** Target prompts a High confidence verdict needs (impact-ledger/method.js HIGH_TARGET_PROMPTS). */
export const HIGH_CONFIDENCE_PROMPTS = 10;

export interface ActionProof {
  row: ImpactRow;
  /** The latest checkpoint's 90% interval of the effect, in points; null without one. */
  interval: { low: number; high: number } | null;
  /** The control prompts behind the latest checkpoint; null before one. */
  controlPrompts: number | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const numberOr = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** The proof of a ship event and its measurement, read defensively, as impactRow reads them. */
export function proofOf(input: ShipRowInput): ActionProof {
  // Who shipped it isn't shown on the card: no viewer, no names.
  const row = impactRow(input, '', new Map());
  const metrics = Array.isArray(input.measurement?.metrics)
    ? input.measurement.metrics.filter(isRecord)
    : [];
  const primary = metrics[0] ?? {};
  const low = numberOr(primary.interval_low);
  const high = numberOr(primary.interval_high);
  return {
    row,
    // Day 7 is a direction only: never a number of points, so no interval either.
    interval: row.checkpoint !== 'd7' && low !== null && high !== null ? { low, high } : null,
    controlPrompts: row.checkpoint ? numberOr(primary.control_prompts) : null,
  };
}

/** What the card's sentence says, and the values its template takes. */
export type ProofLine =
  | { key: 'improved' | 'declined'; points: number; metric: 'visibility' | 'citations' }
  | { key: 'flat'; metric: 'visibility' | 'citations' }
  | { key: 'early'; direction: 'up' | 'flat' | 'down'; verdictOn: string }
  | { key: 'waiting'; earlyOn: string; verdictOn: string }
  | { key: 'notMeasurable'; reason: string };

/** The card's one sentence, from the row's outcome. */
export function proofLine(row: ImpactRow): ProofLine {
  const metric = row.metric ?? 'visibility';
  if (row.outcome === 'not_measurable') {
    return { key: 'notMeasurable', reason: row.notMeasurableReason ?? 'other' };
  }
  if (row.outcome === 'pending') {
    const verdictOn = checkpointDue(row.shippedAt, 'd14');
    return row.checkpoint === 'd7' && row.direction
      ? { key: 'early', direction: row.direction, verdictOn }
      : { key: 'waiting', earlyOn: checkpointDue(row.shippedAt, 'd7'), verdictOn };
  }
  if (row.outcome === 'no_meaningful_change' || row.effect === null) {
    return { key: 'flat', metric };
  }
  return {
    key: row.outcome === 'declined' ? 'declined' : 'improved',
    points: Math.abs(row.effect),
    metric,
  };
}

/**
 * What would make the measurement stronger, said under the card: a
 * verdict's confidence held back by too few target prompts, or how to fix a
 * change that couldn't be measured. Null when there is nothing to do.
 */
export type ProofHint =
  | { key: 'morePrompts'; needed: number; count: number }
  | { key: 'highNeeds'; needed: number }
  | {
      key: 'fix';
      reason:
        | 'too_few_prompts'
        | 'no_targets'
        | 'too_few_controls'
        | 'too_few_runs'
        | 'overlapping_change';
    };

const FIXABLE = new Set(['too_few_controls', 'too_few_runs', 'overlapping_change']);

export function proofHint(row: ImpactRow): ProofHint | null {
  if (row.outcome === 'not_measurable') {
    const reason = row.notMeasurableReason ?? '';
    if (reason === 'too_few_prompts' || reason === 'no_targets') {
      return {
        key: 'morePrompts',
        needed: VERDICT_TARGET_PROMPTS,
        count: Math.max(0, VERDICT_TARGET_PROMPTS - row.targetPrompts),
      };
    }
    return FIXABLE.has(reason)
      ? { key: 'fix', reason: reason as Extract<ProofHint, { key: 'fix' }>['reason'] }
      : null;
  }
  if (row.confidence && row.confidence !== 'high' && row.targetPrompts < HIGH_CONFIDENCE_PROMPTS) {
    return { key: 'highNeeds', needed: HIGH_CONFIDENCE_PROMPTS };
  }
  return null;
}

/** The Actions list's tag: a verdict that counts (Medium or High, as Reports counts them), or Measuring. */
export type ProofTag = { kind: 'proven'; effect: number } | { kind: 'measuring' };

/** A list row's tag from its measurement's outcome, confidence and primary effect; null for none. */
export function proofTagOf(measurement: Record<string, unknown> | null): ProofTag | null {
  if (!measurement) return null;
  const outcome = measurement.outcome as ImpactOutcome | undefined;
  if (outcome === 'pending') return { kind: 'measuring' };
  if (outcome !== 'improved') return null;
  if (measurement.confidence !== 'medium' && measurement.confidence !== 'high') return null;
  const metrics = Array.isArray(measurement.metrics) ? measurement.metrics.filter(isRecord) : [];
  const effect = numberOr(metrics[0]?.effect);
  return effect !== null && effect > 0 ? { kind: 'proven', effect } : null;
}
