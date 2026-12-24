import { describe, expect, it } from 'vitest';
import { activeBrandCookie, homeBrandId } from './active-brand-cookie';

describe('activeBrandCookie', () => {
  it('keeps the brand for a year, site-wide, Secure on https', () => {
    expect(activeBrandCookie('b1', { secure: true })).toBe(
      'ansvisor_active_brand=b1; path=/; max-age=31536000; SameSite=Lax; Secure',
    );
    expect(activeBrandCookie('b1', { secure: false })).not.toContain('Secure');
  });
});

describe('homeBrandId', () => {
  const brands = [{ id: 'new' }, { id: 'old' }];

  it('is the cookie’s brand while it is one of the person’s', () => {
    expect(homeBrandId(brands, 'old')).toBe('old');
  });

  it('is the newest brand without a cookie, or with one for another brand', () => {
    expect(homeBrandId(brands, undefined)).toBe('new');
    expect(homeBrandId(brands, 'gone')).toBe('new');
  });

  it('leaves a hidden demo brand out, and has none without brands', () => {
    const withDemo = [{ id: 'demo', is_demo: true, demo_hidden_at: '2026-11-01' }, ...brands];
    expect(homeBrandId(withDemo, 'demo')).toBe('new');
    expect(homeBrandId([{ id: 'demo', is_demo: true, demo_hidden_at: null }], null)).toBe('demo');
    expect(homeBrandId([], 'b1')).toBeNull();
  });
});
