import { describe, expect, it } from 'vitest';
import { parseDataStatus, showsDataStatus } from './data-status';

/** A night's record as the nightly run keeps it (server generate.js). */
const night = (maturity: unknown) => ({ signals: {}, actions: { created: 0, maturity } });

describe('parseDataStatus', () => {
  it('reads the runs and the watched findings', () => {
    expect(
      parseDataStatus(
        night({
          runs: { have: 3, need: 7 },
          days: { search_console: { have: 12, need: 28 } },
          watching: [
            {
              kind: 'create_content_for_topics',
              signals: 2,
              wait: { unit: 'runs', have: 3, need: 7 },
            },
            {
              kind: 'recover_search_performance',
              signals: 1,
              wait: { unit: 'days', source: 'search_console', have: 12, need: 28 },
            },
          ],
        }),
      ),
    ).toEqual({
      runs: { have: 3, need: 7 },
      watching: [
        { kind: 'create_content_for_topics', signals: 2, wait: { unit: 'runs', have: 3, need: 7 } },
        {
          kind: 'recover_search_performance',
          signals: 1,
          wait: { unit: 'days', source: 'search_console', have: 12, need: 28 },
        },
      ],
    });
  });

  it('reads none from a night before data maturity, or no night', () => {
    expect(parseDataStatus(night(undefined))).toBeNull();
    expect(parseDataStatus({ signals: {}, actions: { created: 1 } })).toBeNull();
    expect(parseDataStatus(null)).toBeNull();
    expect(parseDataStatus('nonsense')).toBeNull();
  });

  it('reads a finding waiting to last', () => {
    const status = parseDataStatus(
      night({
        runs: { have: 30, need: 7 },
        watching: [{ kind: 'a', signals: 2, wait: { unit: 'lasting', have: 1, need: 3 } }],
      }),
    );
    expect(status?.watching).toEqual([
      { kind: 'a', signals: 2, wait: { unit: 'lasting', have: 1, need: 3 } },
    ]);
  });

  it('drops a watched finding it can’t read', () => {
    const status = parseDataStatus(
      night({
        runs: { have: 3, need: 7 },
        watching: [
          { kind: '', signals: 1, wait: { unit: 'runs', have: 3, need: 7 } },
          { kind: 'a', signals: 1, wait: { unit: 'weeks', have: 3, need: 7 } },
          { kind: 'b', signals: 1, wait: { unit: 'runs', have: -1, need: 7 } },
          { kind: 'c', wait: { unit: 'runs', have: 3, need: 7 } },
          'nonsense',
        ],
      }),
    );
    expect(status?.watching).toEqual([
      { kind: 'c', signals: 0, wait: { unit: 'runs', have: 3, need: 7 } },
    ]);
  });
});

describe('showsDataStatus', () => {
  it('shows while the data builds up or a finding is watched', () => {
    expect(showsDataStatus({ runs: { have: 3, need: 7 }, watching: [] })).toBe(true);
    expect(
      showsDataStatus({
        runs: { have: 30, need: 7 },
        watching: [{ kind: 'a', signals: 1, wait: { unit: 'nights', have: 1, need: 3 } }],
      }),
    ).toBe(true);
    expect(showsDataStatus({ runs: { have: 7, need: 7 }, watching: [] })).toBe(false);
    expect(showsDataStatus(null)).toBe(false);
  });
});
