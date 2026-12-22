// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { daysBetween, failureCause, isDay, providerName } from './sentiment-repair';

/** The staff Sentiment page's checks: the days, and what a failure asks of a person. */

describe('failureCause', () => {
  it('reads a refused key, an account out of credit and a missing key', () => {
    expect(failureCause({ status: 401, message: 'Request failed' })).toBe('key');
    expect(failureCause({ status: null, message: '401 No auth credentials found' })).toBe('key');
    expect(failureCause({ status: null, message: 'Incorrect API key provided: [key]' })).toBe(
      'key',
    );
    expect(failureCause({ status: 402, message: 'Payment required' })).toBe('credit');
    expect(
      failureCause({ status: 429, message: 'You exceeded your current quota, check billing' }),
    ).toBe('credit');
    expect(failureCause({ status: null, message: 'Provider "openai" is not configured.' })).toBe(
      'missing',
    );
  });

  it('leaves any other failure to the people who read it', () => {
    expect(failureCause({ status: 500, message: 'Internal server error' })).toBeNull();
    expect(failureCause({ status: 429, message: 'Rate limit reached, slow down' })).toBeNull();
    expect(failureCause({ status: null, message: 'Unexpected sentiment answer' })).toBeNull();
  });
});

describe('days', () => {
  it('takes a real day only, and counts a range with both ends', () => {
    expect(isDay('2026-12-12')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('12/12/2026')).toBe(false);
    expect(daysBetween('2026-12-12', '2026-12-14')).toBe(3);
    expect(daysBetween('2025-12-15', '2026-12-15')).toBe(366);
  });
});

describe('providerName', () => {
  it('names the providers people know, and leaves others as they are', () => {
    expect(providerName('openrouter')).toBe('OpenRouter');
    expect(providerName('openai')).toBe('OpenAI');
    expect(providerName('acme')).toBe('acme');
  });
});
