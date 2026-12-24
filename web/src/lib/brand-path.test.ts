import { describe, expect, it } from 'vitest';
import {
  BRANDS_SETTINGS_PATH,
  brandPagePath,
  brandSettingsPath,
  conversionsSettingsPath,
} from './brand-path';

describe('brandPagePath', () => {
  it('keeps the brand page, for the other brand', () => {
    expect(brandPagePath('/dashboard/settings/brands/a1', 'b2')).toBe(
      '/dashboard/settings/brands/b2',
    );
    expect(brandPagePath('/dashboard/brands/a1/prompts', 'b2')).toBe(
      '/dashboard/brands/b2/prompts',
    );
    expect(brandPagePath('/dashboard/brands/a1', 'b2')).toBe('/dashboard/brands/b2');
  });

  it('is null off a brand page, the brands list and the new-brand page', () => {
    expect(brandPagePath('/dashboard/brands', 'b2')).toBeNull();
    expect(brandPagePath(BRANDS_SETTINGS_PATH, 'b2')).toBeNull();
    expect(brandPagePath('/dashboard/brands/new', 'b2')).toBeNull();
    expect(brandPagePath('/dashboard/content/plan', 'b2')).toBeNull();
  });
});

describe('brandSettingsPath', () => {
  it("opens a brand's settings in Settings › Brands, on a tab when one is named", () => {
    expect(BRANDS_SETTINGS_PATH).toBe('/dashboard/settings/brands');
    expect(brandSettingsPath('b1')).toBe('/dashboard/settings/brands/b1');
    expect(brandSettingsPath('b1', 'tracking')).toBe('/dashboard/settings/brands/b1?tab=tracking');
    expect(brandSettingsPath('b1', null)).toBe('/dashboard/settings/brands/b1');
  });

  it('keeps an odd id inside its own path segment', () => {
    expect(brandSettingsPath('a/b?c')).toBe('/dashboard/settings/brands/a%2Fb%3Fc');
  });
});

describe('conversionsSettingsPath', () => {
  it('opens the Tracking tab at the brand’s conversions card', () => {
    expect(conversionsSettingsPath('b1')).toBe(
      '/dashboard/settings/brands/b1?tab=tracking#conversions',
    );
  });
});
