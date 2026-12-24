// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cleanRequestNote, requestBrandSchema, soonKeySchema } from './integration-requests';

/** "Don't see yours?" notes and request keys, checked alike in the browser and on the server. */

describe('cleanRequestNote', () => {
  it('runs spaces and line breaks together, drops control characters and trims', () => {
    expect(cleanRequestNote('  Shopware\n\t 6 \u0007 ')).toEqual({ ok: true, note: 'Shopware 6' });
  });

  it('takes 2 to 200 characters, counting each emoji once', () => {
    expect(cleanRequestNote('x')).toEqual({ ok: false, problem: 'short' });
    expect(cleanRequestNote('   ')).toEqual({ ok: false, problem: 'short' });
    expect(cleanRequestNote(42)).toEqual({ ok: false, problem: 'short' });
    expect(cleanRequestNote('a'.repeat(200))).toMatchObject({ ok: true });
    expect(cleanRequestNote('a'.repeat(201))).toEqual({ ok: false, problem: 'long' });
    expect(cleanRequestNote('🛒'.repeat(200))).toMatchObject({ ok: true });
  });
});

describe('the request schemas', () => {
  it('takes only a Coming soon key', () => {
    expect(soonKeySchema.safeParse('shopify').success).toBe(true);
    expect(soonKeySchema.safeParse('other').success).toBe(false);
    expect(soonKeySchema.safeParse('webflow').success).toBe(false);
  });

  it('takes a brand id or none', () => {
    expect(requestBrandSchema.safeParse(null).success).toBe(true);
    expect(requestBrandSchema.safeParse('22222222-2222-2222-2222-222222222222').success).toBe(true);
    expect(requestBrandSchema.safeParse('b1').success).toBe(false);
  });
});
