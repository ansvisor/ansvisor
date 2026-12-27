import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FACTS_FRESH_MS,
  isFactFresh,
  onViewFacts,
  playbookFactOf,
  rememberViewFacts,
  resetViewFacts,
  viewFactsOf,
} from './view-facts';

/** What the Actions tab's three views know of a brand, kept for the visit. */
describe('view facts', () => {
  beforeEach(() => resetViewFacts());
  afterEach(() => vi.useRealTimers());

  it('adds what each view read, brand by brand, and guesses nothing', () => {
    rememberViewFacts('b1', { doneThisWeek: 2, openActions: 7 });
    rememberViewFacts('b1', { todayRows: 5 });
    expect(viewFactsOf('b1')).toEqual({ doneThisWeek: 2, openActions: 7, todayRows: 5 });
    expect(viewFactsOf('b2')).toEqual({});
    expect(viewFactsOf(null)).toEqual({});
  });

  it('tells the page only when something changed', () => {
    const listener = vi.fn();
    const stop = onViewFacts(listener);
    rememberViewFacts('b1', { openActions: 7 });
    const facts = viewFactsOf('b1');
    rememberViewFacts('b1', { openActions: 7 });
    expect(listener).toHaveBeenCalledTimes(1);
    // The same object, so the page doesn't draw again.
    expect(viewFactsOf('b1')).toBe(facts);
    stop();
    rememberViewFacts('b1', { openActions: 6 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('takes a part as read for a few minutes, that part only', () => {
    vi.useFakeTimers();
    rememberViewFacts('b1', { playbook: null }, 'playbook');
    expect(isFactFresh('b1', 'playbook')).toBe(true);
    expect(isFactFresh('b1', 'overview')).toBe(false);
    expect(isFactFresh('b2', 'playbook')).toBe(false);
    vi.advanceTimersByTime(FACTS_FRESH_MS);
    expect(isFactFresh('b1', 'playbook')).toBe(false);
  });

  it('keeps null apart from not read, for a brand without a playbook', () => {
    expect(playbookFactOf(null)).toBeNull();
    expect('playbook' in viewFactsOf('b1')).toBe(false);
    rememberViewFacts('b1', { playbook: null });
    expect('playbook' in viewFactsOf('b1')).toBe(true);
  });
});
