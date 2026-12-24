import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The suggestion list filled up as it runs low (owner, 2026-12-14): the
 * route's whole path is tested in routes/prompts-suggestions-refresh.test.js;
 * here, the day each brand's top-up is counted on.
 */

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./prompt-suggestion-refresh.js', () => ({ refreshBrandSuggestions: vi.fn() }));

const { MAX_BRANDS, resetTopUps, takeTopUp } = await import('./suggestion-top-up.js');

const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 11, 14, 12);

beforeEach(() => resetTopUps());

describe('takeTopUp', () => {
  it('gives each brand one top-up a day (UTC), again the next day', () => {
    expect(takeTopUp('b1', NOON)).toBe(true);
    expect(takeTopUp('b1', NOON + 11 * 60 * 60 * 1000)).toBe(false);
    expect(takeTopUp('b2', NOON)).toBe(true);
    expect(takeTopUp('b1', NOON + DAY / 2)).toBe(true);
  });

  it('forgets the brand whose day began first once it keeps MAX_BRANDS', () => {
    for (let i = 0; i < MAX_BRANDS; i += 1) takeTopUp(`b${i}`, NOON);
    expect(takeTopUp('another', NOON)).toBe(true);
    // The first brand's top-up was forgotten; the second's is still kept.
    expect(takeTopUp('b0', NOON)).toBe(true);
    expect(takeTopUp('b2', NOON)).toBe(false);
  });
});
