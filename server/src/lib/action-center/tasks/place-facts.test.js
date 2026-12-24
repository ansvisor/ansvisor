import { describe, expect, it } from 'vitest';
import { PLATFORM_KINDS, placeFacts, regionName } from './place-facts.js';

/**
 * What a country or platform action's signal measured (AC queue 6, 12-10),
 * read from the signal row: the place, the best one and the two rates.
 */

describe('regionName', () => {
  it('names a country, a US state or a city, in the locale', () => {
    expect(regionName('DE')).toBe('Germany');
    expect(regionName('de', 'de')).toBe('Deutschland');
    expect(regionName('US-CA')).toBe('California');
    expect(regionName('TR~ISTANBUL')).toBe('Istanbul');
  });

  it('keeps a code nothing names, and names nothing for no code', () => {
    expect(regionName('nope')).toBe('nope');
    expect(regionName('')).toBeNull();
    expect(regionName(null)).toBeNull();
  });
});

describe('placeFacts', () => {
  it('reads a country gap: the region against the best one', () => {
    const signal = {
      kind: 'country_gap',
      previous_value: '48',
      current_value: 12.5,
      payload: { region: 'DE', bestRegion: 'US-CA' },
    };
    expect(placeFacts({ region: 'DE' }, [signal])).toEqual({
      kind: 'country',
      place: 'DE',
      best: 'US-CA',
      now: 12.5,
      before: 48,
    });
  });

  it('reads a platform gap, and a platform falling since last week', () => {
    const gap = {
      kind: 'platform_gap',
      previous_value: 60,
      current_value: 20,
      payload: { platform: 'perplexity-web', bestPlatform: 'chatgpt-web' },
    };
    expect(placeFacts({}, [gap])).toMatchObject({
      kind: 'platformGap',
      place: 'perplexity-web',
      best: 'chatgpt-web',
    });
    const drop = { kind: 'platform_drop', previous_value: 42, current_value: null, payload: {} };
    expect(placeFacts({ targets: [{ id: 'gemini-web' }] }, [drop])).toEqual({
      kind: 'platformFall',
      place: 'gemini-web',
      best: null,
      now: null,
      before: 42,
    });
    expect(PLATFORM_KINDS.has('platform_slipping')).toBe(true);
  });

  it('reads nothing for another signal, or one naming no place', () => {
    expect(placeFacts({}, [{ kind: 'sharp_drop', payload: {} }])).toBeNull();
    expect(placeFacts({}, [{ kind: 'country_gap', payload: {} }])).toBeNull();
    expect(placeFacts()).toBeNull();
  });
});
