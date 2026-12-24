import { describe, expect, it } from 'vitest';
import {
  ADS_PERIODS,
  ADS_TABS,
  ALL_ADS_TABS,
  DEFAULT_ADS_PERIOD,
  adsTabOf,
  adsTabsShown,
} from './tabs';

/** Ads' tabs by the address's hash, as the mockup keeps them (ADS-01 §11 `ads.tab`). */

describe('adsTabOf', () => {
  it('lists the five tabs in the mockup’s order', () => {
    expect(ALL_ADS_TABS).toEqual(['ov', 'op', 'sov', 'cmp', 'con']);
    expect(adsTabsShown(true)).toEqual(ALL_ADS_TABS);
  });

  it('shows no Paid SoV tab while Google Ads isn’t live (ChatGPT Ads only)', () => {
    expect(ADS_TABS).toEqual(['ov', 'op', 'cmp', 'con']);
    expect(adsTabsShown(false)).toEqual(ADS_TABS);
    expect(adsTabOf('#sov')).toBe('ov');
    expect(adsTabOf('#sov', adsTabsShown(true))).toBe('sov');
  });

  it('reads a tab from the hash, with or without its #', () => {
    expect(adsTabOf('#op')).toBe('op');
    expect(adsTabOf('cmp')).toBe('cmp');
    expect(adsTabOf('#con')).toBe('con');
  });

  it('opens the Overview for no hash or one it doesn’t know', () => {
    for (const hash of ['', '#', '#ov', '#OP', '#campaigns', null, undefined]) {
      expect(adsTabOf(hash)).toBe('ov');
    }
  });

  it('offers 7, 30 and 90 days, 30 first', () => {
    expect(ADS_PERIODS).toEqual(['7d', '30d', '90d']);
    expect(DEFAULT_ADS_PERIOD).toBe('30d');
  });
});
