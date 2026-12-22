import { describe, expect, it } from 'vitest';
import {
  competitorIdOf,
  pickRivalAlerts,
  rivalFigures,
  stillDismissed,
  type RivalSignal,
} from './rival-alerts';

const NOW = new Date('2026-12-20T09:00:00Z');
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 3, 30)).toISOString();
/** Nightly runs on Dec 13–20. */
const RUNS = [13, 14, 15, 16, 17, 18, 19, 20].map(day);

const signal = (over: Partial<RivalSignal> = {}): RivalSignal => ({
  id: 's1',
  kind: 'competitor_crossed',
  competitorId: 'c1',
  competitorName: 'Acme',
  competitorRate: 58,
  brandRate: 56,
  detectedAt: day(15),
  lastDetectedAt: day(20),
  actionId: 'a1',
  ...over,
});

describe('pickRivalAlerts', () => {
  it('shows a pass that lasted several runs up to the latest, with its runs', () => {
    const alerts = pickRivalAlerts([signal()], RUNS, NOW);
    expect(alerts.passed).toEqual({
      signalId: 's1',
      competitorId: 'c1',
      name: 'Acme',
      them: 58,
      you: 56,
      actionId: 'a1',
      seen: { seen: 6, runs: 7 },
    });
    expect(alerts.morePassed).toBe(0);
  });

  it('never shows a one-day pass, or one the latest run no longer found', () => {
    expect(pickRivalAlerts([signal({ detectedAt: day(20) })], RUNS, NOW).passed).toBeNull();
    expect(pickRivalAlerts([signal({ lastDetectedAt: day(18) })], RUNS, NOW).passed).toBeNull();
  });

  it('shows the widest pass and counts the others', () => {
    const alerts = pickRivalAlerts(
      [
        signal(),
        signal({ id: 's2', competitorId: 'c2', competitorName: 'Bravo', competitorRate: 63 }),
        signal({ id: 's3', competitorId: 'c3', competitorName: 'Cedar', competitorRate: 57 }),
      ],
      RUNS,
      NOW,
    );
    expect(alerts.passed?.name).toBe('Bravo');
    expect(alerts.morePassed).toBe(2);
  });

  it('shows an overtake of the week, unless that competitor is ahead again', () => {
    const overtake = signal({
      id: 'o1',
      kind: 'competitor_overtaken',
      competitorId: 'c9',
      competitorName: 'Delta',
      competitorRate: 51,
      detectedAt: day(18),
      lastDetectedAt: day(18),
      actionId: null,
    });
    expect(pickRivalAlerts([overtake], RUNS, NOW).overtook?.name).toBe('Delta');
    expect(
      pickRivalAlerts([overtake, signal({ competitorId: 'c9' })], RUNS, NOW).overtook,
    ).toBeNull();
    expect(pickRivalAlerts([{ ...overtake, detectedAt: day(10) }], RUNS, NOW).overtook).toBeNull();
  });

  it('leaves out closed alerts and nameless signals', () => {
    const alerts = pickRivalAlerts(
      [signal(), signal({ id: 's2', competitorName: ' ' })],
      RUNS,
      NOW,
      new Set(['s1']),
    );
    expect(alerts.passed).toBeNull();
    expect(alerts.morePassed).toBe(0);
  });
});

describe('the helpers', () => {
  it('reads the competitor from the dedup key and the figures from the payload', () => {
    expect(competitorIdOf('competitor_crossed:c1')).toBe('c1');
    expect(competitorIdOf(null)).toBeNull();
    expect(rivalFigures({ competitorName: 'Acme', competitorRate: 58, brandRate: 'x' })).toEqual({
      competitorName: 'Acme',
      competitorRate: 58,
      brandRate: null,
    });
  });

  it('keeps a closed alert hidden for a week', () => {
    const at = NOW.getTime();
    expect(stillDismissed(at, at + 6 * 86_400_000)).toBe(true);
    expect(stillDismissed(at, at + 7 * 86_400_000)).toBe(false);
  });
});
