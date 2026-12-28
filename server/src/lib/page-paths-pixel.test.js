import { describe, expect, it, vi } from 'vitest';
import { realPagePath } from './page-paths.js';

vi.mock('../config/supabase.js', () => ({ default: {}, supabaseAdmin: {} }));

const { aggregateByPage } = await import('./ga-suggestions.js');

const SANDBOX = '/web-pixels@0a1b2c3dw4e5f/custom/web-pixel-12345@7/sandbox/modern';

describe('realPagePath', () => {
  it('reads a Shopify pixel’s sandbox address as the page it shows', () => {
    expect(realPagePath(`${SANDBOX}/pages/about`)).toBe('/pages/about');
    expect(realPagePath(SANDBOX)).toBe('/');
    expect(realPagePath('/wpm@0a1b/app/web-pixel-9@1/sandbox/products/mug')).toBe('/products/mug');
  });

  it('leaves every other address as it is', () => {
    for (const path of ['', '/', '/pages/sandbox/modern', '/blogs/web-pixels@home', '(not set)']) {
      expect(realPagePath(path)).toBe(path);
    }
    expect(realPagePath(null)).toBe('');
  });

  it('adds the sandbox address up with its page', () => {
    const rows = [
      { landing_page: '/pages/about', sessions: 3 },
      { landing_page: `${SANDBOX}/pages/about`, sessions: 2 },
    ];
    expect(aggregateByPage(rows, ['sessions'])).toEqual([
      { landing_page: '/pages/about', sessions: 5 },
    ]);
  });
});
