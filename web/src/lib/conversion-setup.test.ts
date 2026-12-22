import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CONVERSION_SOURCES,
  conversionStepFor,
  needsConversionSetup,
  parseConversionSetup,
  readConversionSetup,
  showsConversionGuidance,
  type ConversionSource,
} from './conversion-setup';

/** conversion_setup_facts' jsonb (00617) for a brand with AI visits and no source ready. */
const raw = (over: Record<string, unknown> = {}) => ({
  first_visit_at: '2026-12-01T09:00:00Z',
  visits_7d: 31,
  sources: { conversions: false, google_analytics: false, hubspot: false, shopify: false },
  ready: false,
  ...over,
});
/** The same brand with one source ready, as the database answers it. */
const readyWith = (source: ConversionSource) =>
  parseConversionSetup(raw({ sources: { [source]: true }, ready: true }));

describe('reading the facts', () => {
  it('reads the jsonb, each source true only when it says so', () => {
    expect(parseConversionSetup(raw({ sources: { hubspot: true, shopify: 'yes' } }))).toEqual({
      firstVisitAt: '2026-12-01T09:00:00Z',
      visits7d: 31,
      sources: { conversions: false, google_analytics: false, hubspot: true, shopify: false },
      ready: false,
    });
  });

  it('gives null for a brand the caller can’t see, and no visits for a bad count', () => {
    expect(parseConversionSetup(null)).toBeNull();
    expect(parseConversionSetup([raw()])).toBeNull();
    expect(parseConversionSetup(raw({ visits_7d: 'many' }))?.visits7d).toBe(0);
    expect(parseConversionSetup(raw({ visits_7d: -3 }))?.visits7d).toBe(0);
    expect(parseConversionSetup(raw({ visits_7d: 4.7 }))?.visits7d).toBe(4);
    expect(parseConversionSetup(raw({ first_visit_at: '' }))?.firstVisitAt).toBeNull();
  });

  it('asks the database for the brand, and shows nothing when it can’t', async () => {
    const rpc = vi.fn(async () => ({ data: raw(), error: null }));
    const db = { rpc } as unknown as SupabaseClient;
    expect((await readConversionSetup(db, 'b1'))?.visits7d).toBe(31);
    expect(rpc).toHaveBeenCalledWith('conversion_setup_facts', { p_brand_id: 'b1' });
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'no function' } } as never);
    expect(await readConversionSetup(db, 'b1')).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('who is pointed to conversion setup', () => {
  it('a brand whose snippet sees AI visits and measures no customer, for its admins and managers', () => {
    const setup = parseConversionSetup(raw());
    expect(needsConversionSetup(setup)).toBe(true);
    expect(showsConversionGuidance(setup, true)).toBe(true);
  });

  it('nobody once any source is ready', () => {
    for (const source of CONVERSION_SOURCES) {
      const setup = readyWith(source);
      expect(setup?.sources[source]).toBe(true);
      expect(needsConversionSetup(setup)).toBe(false);
      expect(showsConversionGuidance(setup, true)).toBe(false);
    }
  });

  it('nobody before the snippet’s first AI visit, or without the facts', () => {
    const before = parseConversionSetup(raw({ first_visit_at: null, visits_7d: 0 }));
    expect(needsConversionSetup(before)).toBe(false);
    expect(showsConversionGuidance(before, true)).toBe(false);
    expect(showsConversionGuidance(null, true)).toBe(false);
  });

  it('no one who isn’t an admin or a manager', () => {
    expect(showsConversionGuidance(parseConversionSetup(raw()), false)).toBe(false);
  });
});

describe('the set-up step', () => {
  it('is listed for an admin or a manager once AI visits come in, to do until a source is ready', () => {
    expect(conversionStepFor(parseConversionSetup(raw()), true)).toEqual({
      ready: false,
      visits7d: 31,
    });
    // It ticks rather than vanishes.
    expect(conversionStepFor(readyWith('google_analytics'), true)).toEqual({
      ready: true,
      visits7d: 31,
    });
  });

  it('is not listed before the first AI visit, for anyone else, or without the facts', () => {
    expect(conversionStepFor(parseConversionSetup(raw({ first_visit_at: null })), true)).toBe(null);
    expect(conversionStepFor(parseConversionSetup(raw()), false)).toBeNull();
    expect(conversionStepFor(null, true)).toBeNull();
  });
});
