import { describe, it, expect } from 'vitest';
import {
  activationDelta,
  promptLocationCount,
  summarizeLocationRows,
  locationLimitMessage,
  placeNewPrompt,
  planBulkLocationChange,
  promptsThatFit,
  waitingPromptColumns,
} from './prompt-locations';
import { PLANS } from '@/config/plans';

const starter = PLANS.starter; // maxPrompts: 50
const selfHosted = PLANS.self_hosted; // maxPrompts: -1
// An Enterprise contract with no prompt limit (what 00548 keeps for existing
// customers); a new Enterprise starts at 3,000.
const enterprise = {
  ...PLANS.enterprise,
  limits: { ...PLANS.enterprise.limits, maxPrompts: -1 },
};

describe('promptLocationCount', () => {
  it('counts one location per region entry', () => {
    expect(promptLocationCount(['US'])).toBe(1);
    expect(promptLocationCount(['US', 'DE', 'TR'])).toBe(3);
  });

  it('costs one for prompts with no regions — the worker still runs them once', () => {
    expect(promptLocationCount([])).toBe(1);
    expect(promptLocationCount(null)).toBe(1);
    expect(promptLocationCount(undefined)).toBe(1);
  });

  it('counts a weekly prompt a fifth of its locations, whatever its runs (00659)', () => {
    expect(promptLocationCount(['US'], 1, 'weekly')).toBe(0.2);
    expect(promptLocationCount(['US', 'DE', 'TR', 'FR', 'GB'], 3, 'weekly')).toBe(1);
    expect(promptLocationCount(['US', 'DE'], 2, 'daily')).toBe(4);
    expect(promptLocationCount(['US'], 1, 'monthly')).toBe(1);
  });
});

describe('summarizeLocationRows', () => {
  it('totals the per-brand rows the RPC returns', () => {
    const usage = summarizeLocationRows([
      { brand_id: 'a', locations: 3 },
      { brand_id: 'b', locations: 1 },
    ]);
    expect(usage.total).toBe(4);
    expect(usage.byBrand.get('a')).toBe(3);
    expect(usage.byBrand.get('b')).toBe(1);
  });

  it("counts the brands the caller can't access in the total, but names none of them (00390)", () => {
    const usage = summarizeLocationRows([
      { brand_id: 'a', locations: 3 },
      { brand_id: null, locations: 7 },
    ]);
    expect(usage.total).toBe(10);
    expect([...usage.byBrand]).toEqual([['a', 3]]);
  });

  it('returns zero usage for no rows', () => {
    const usage = summarizeLocationRows([]);
    expect(usage.total).toBe(0);
    expect(usage.byBrand.size).toBe(0);
  });
});

describe('locationLimitMessage', () => {
  it('never rejects on the -1 sentinel (self-host and enterprise stay unmetered)', () => {
    expect(locationLimitMessage(selfHosted, 10_000, 500)).toBeNull();
    expect(locationLimitMessage(enterprise, 10_000, 500)).toBeNull();
  });

  it('allows landing exactly on the limit (inclusive cap)', () => {
    expect(locationLimitMessage(starter, 49, 1)).toBeNull();
    expect(locationLimitMessage(starter, 0, 50)).toBeNull();
  });

  it('rejects the first location past the limit', () => {
    expect(locationLimitMessage(starter, 50, 1)).not.toBeNull();
    expect(locationLimitMessage(starter, 49, 2)).not.toBeNull();
  });

  it('measures the delta, not one: a multi-location add near the limit is rejected', () => {
    // 48 used + a prompt targeting 3 locations = 51 > 50, even though a
    // row-count check (48 < 50) would have let it through.
    expect(locationLimitMessage(starter, 48, 3)).not.toBeNull();
  });

  it('always allows changes that add nothing, even over the limit', () => {
    // Re-saving unchanged at the cap, or after a plan downgrade left the org
    // over its limit, must not brick the existing set.
    expect(locationLimitMessage(starter, 50, 0)).toBeNull();
    expect(locationLimitMessage(starter, 120, 0)).toBeNull();
    expect(locationLimitMessage(starter, 120, -5)).toBeNull();
  });

  it('spells out the location math in the message', () => {
    const msg = locationLimitMessage(starter, 48, 5);
    expect(msg).toContain('50 active prompt locations');
    expect(msg).toContain("paused prompts don't count");
    expect(msg).toContain('53');
    expect(msg).toContain('48 in place + 5 added');
    expect(msg).toContain('Remove or pause 3 locations');
  });

  it('uses singular grammar for a single excess location', () => {
    expect(locationLimitMessage(starter, 50, 1)).toContain('Remove or pause 1 location ');
  });
});

describe('activationDelta', () => {
  it('counts every location of each paused prompt being resumed', () => {
    expect(
      activationDelta([
        { isActive: false, regions: ['US', 'DE'] },
        { isActive: false, regions: [] },
        { isActive: true, regions: ['TR'] },
      ]),
    ).toBe(3);
  });

  it('costs nothing to "resume" prompts that are already active', () => {
    expect(activationDelta([{ isActive: true, regions: ['US', 'DE'] }])).toBe(0);
    expect(activationDelta([])).toBe(0);
  });

  it('closes the pause-and-refill loophole', () => {
    // 50 of 50 active after pausing 10 and adding 10 new ones: resuming
    // the old ten would need 10 more, which the plan doesn't have.
    const resuming = Array.from({ length: 10 }, () => ({ isActive: false, regions: ['US'] }));
    expect(locationLimitMessage(starter, 50, activationDelta(resuming))).not.toBeNull();
  });

  it('brings a weekly prompt back at a fifth (00659)', () => {
    const resuming = Array.from({ length: 5 }, () => ({
      isActive: false,
      regions: ['US'],
      trackingFrequency: 'weekly',
    }));
    expect(activationDelta(resuming)).toBeCloseTo(1);
    // Room for fractions only while the whole count stays within the plan.
    expect(locationLimitMessage(starter, 49, 0.4)).toBeNull();
    expect(locationLimitMessage(starter, 50, 0.2)).toMatch(
      /would use 51 \(50 in place \+ 1 added\)/,
    );
  });
});

describe('planBulkLocationChange', () => {
  const prompts = [
    { id: 'a', regions: ['US'] },
    { id: 'b', regions: ['US', 'DE'] },
    { id: 'c', regions: ['TR'] },
  ];

  it('adds a location only where it is missing', () => {
    const plan = planBulkLocationChange(prompts, 'add', ['DE']);
    expect(plan.changes.map((c) => c.promptId)).toEqual(['a', 'c']);
    expect(plan.changes[0].regions).toEqual(['US', 'DE']);
    // 'b' already had DE — no cost, no write.
    expect(plan.unchanged).toBe(1);
    expect(plan.delta).toBe(2);
  });

  it('appends rather than reorders, so existing targeting is untouched', () => {
    const plan = planBulkLocationChange([{ id: 'a', regions: ['DE', 'US'] }], 'add', ['TR']);
    expect(plan.changes[0].regions).toEqual(['DE', 'US', 'TR']);
  });

  it('removes a location and frees capacity', () => {
    const plan = planBulkLocationChange(prompts, 'remove', ['DE']);
    expect(plan.changes.map((c) => c.promptId)).toEqual(['b']);
    expect(plan.changes[0].regions).toEqual(['US']);
    expect(plan.delta).toBe(-1);
    expect(plan.unchanged).toBe(2);
  });

  it('never empties a prompt — single-location prompts are skipped, not emptied', () => {
    // 'a' and 'c' each target one location; removing it would make them
    // untrackable, so they stay and are reported.
    const plan = planBulkLocationChange(prompts, 'remove', ['US', 'TR']);
    expect(plan.blocked).toBe(2);
    expect(plan.changes.map((c) => c.promptId)).toEqual(['b']);
    expect(plan.changes[0].regions).toEqual(['DE']);
  });

  it('counts a batch add as one location per prompt', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, regions: ['US'] }));
    expect(planBulkLocationChange(many, 'add', ['DE']).delta).toBe(40);
  });

  it('prices multiple locations per prompt', () => {
    const plan = planBulkLocationChange([{ id: 'a', regions: ['US'] }], 'add', ['DE', 'TR']);
    expect(plan.delta).toBe(2);
    expect(plan.changes[0].regions).toEqual(['US', 'DE', 'TR']);
  });

  it('normalizes case and ignores duplicates in the requested list', () => {
    const plan = planBulkLocationChange([{ id: 'a', regions: ['US'] }], 'add', [
      'de',
      'DE',
      ' de ',
    ]);
    expect(plan.delta).toBe(1);
    expect(plan.changes[0].regions).toEqual(['US', 'DE']);
  });

  it('does nothing when no location is chosen', () => {
    const plan = planBulkLocationChange(prompts, 'add', []);
    expect(plan).toEqual({ changes: [], unchanged: 0, blocked: 0, delta: 0 });
  });

  it('charges nothing for the first location of a prompt that had none', () => {
    // An empty region list already costs one — the worker runs it untargeted
    // once — so naming that location is free.
    const plan = planBulkLocationChange([{ id: 'a', regions: [] }], 'add', ['DE']);
    expect(plan.changes[0].regions).toEqual(['DE']);
    expect(plan.delta).toBe(0);
  });

  it('removes from many prompts with a long list of codes in time near its length', () => {
    // A removal's codes aren't checked against the known locations.
    const codes = Array.from({ length: 60_000 }, (_, i) => `X${i}`).concat('DE');
    const prompts = Array.from({ length: 2_000 }, (_, i) => ({
      id: `p${i}`,
      regions: ['US', 'DE', 'US-CA', 'TR~ISTANBUL'],
    }));
    const started = performance.now();
    const plan = planBulkLocationChange(prompts, 'remove', codes);
    expect(performance.now() - started).toBeLessThan(500);
    expect(plan.changes).toHaveLength(2_000);
    expect(plan.changes[0].regions).toEqual(['US', 'US-CA', 'TR~ISTANBUL']);
    expect(plan.delta).toBe(-2_000);
  });
});

describe('planBulkLocationChange on paused prompts', () => {
  it("writes the change but doesn't count it until the prompt is resumed", () => {
    const plan = planBulkLocationChange(
      [
        { id: 'a', regions: ['US'], isActive: true },
        { id: 'b', regions: ['US'], isActive: false },
      ],
      'add',
      ['DE'],
    );
    expect(plan.changes.map((c) => c.promptId)).toEqual(['a', 'b']);
    expect(plan.delta).toBe(1);
  });
});

describe('waiting (plan full) (Simplify PR 15)', () => {
  it('tracks every prompt that fits, landing exactly on the cap included', () => {
    expect(promptsThatFit(starter, 47, [1, 1, 1])).toBe(3);
    expect(placeNewPrompt(starter, 49, 1)).toBe('track');
  });

  it('keeps the ones past the limit waiting, in the order given', () => {
    expect(promptsThatFit(starter, 48, [1, 1, 1, 1])).toBe(2);
    expect(placeNewPrompt(starter, 50, 1)).toBe('wait');
  });

  it('counts a prompt once per location it targets', () => {
    expect(placeNewPrompt(starter, 48, 2)).toBe('track');
    expect(placeNewPrompt(starter, 48, 3)).toBe('wait');
    // A three-location prompt that doesn't fit stops the run: the
    // one-location prompt after it waits too, as import_prompts does.
    expect(promptsThatFit(starter, 48, [1, 3, 1])).toBe(1);
  });

  it('counts the whole organization, so a second brand waits when the first used the plan', () => {
    // 50 locations used on another brand of the same organization.
    expect(placeNewPrompt(starter, 50, 1)).toBe('wait');
  });

  it('never makes a prompt wait on an unlimited plan', () => {
    expect(promptsThatFit(selfHosted, 10_000, [3, 3])).toBe(2);
    expect(placeNewPrompt(enterprise, 10_000, 5)).toBe('track');
  });

  it('keeps an org already over its limit waiting, as it refused before', () => {
    expect(placeNewPrompt(starter, 60, 1)).toBe('wait');
    expect(promptsThatFit(starter, 60, [])).toBe(0);
  });

  it('saves a waiting prompt inactive, with the time it started waiting', () => {
    expect(waitingPromptColumns(new Date('2026-11-11T10:00:00Z'))).toEqual({
      is_active: false,
      waiting_since: '2026-11-11T10:00:00.000Z',
    });
  });
});

describe('runs per day (00638)', () => {
  it('counts a prompt’s locations once for each run a day', () => {
    expect(promptLocationCount(['TR', 'DE'], 3)).toBe(6);
    expect(promptLocationCount([], 2)).toBe(2);
    expect(promptLocationCount(['TR'], undefined)).toBe(1);
    // Not a number of runs: one run, as the column's default.
    expect(promptLocationCount(['TR'], 9)).toBe(1);
  });

  it('brings a paused prompt’s runs back when it is resumed', () => {
    expect(activationDelta([{ isActive: false, regions: ['TR', 'DE'], dailyRuns: 2 }])).toBe(4);
  });

  it('prices a location added to a prompt on more runs once a run', () => {
    const plan = planBulkLocationChange(
      [
        { id: 'a', regions: ['TR'], dailyRuns: 3 },
        { id: 'b', regions: ['TR'] },
      ],
      'add',
      ['DE'],
    );
    expect(plan.changes.map((c) => c.delta)).toEqual([3, 1]);
    expect(plan.delta).toBe(4);
  });
});
