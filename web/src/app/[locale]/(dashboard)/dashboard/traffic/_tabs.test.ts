import { describe, expect, it } from 'vitest';
import { DEFAULT_TRAFFIC_TAB, TRAFFIC_TABS, trafficTabOf } from './_tabs';

/** AI Traffic's tab from the address: `?tab=`, a section's anchor, or Overview. */

describe('trafficTabOf', () => {
  it('opens Overview on the page’s older links, with no tab', () => {
    expect(DEFAULT_TRAFFIC_TAB).toBe('overview');
    expect(trafficTabOf('')).toBe('overview');
    expect(trafficTabOf('?jobId=1', '')).toBe('overview');
  });

  it('opens the tab the address names, and Overview for one it doesn’t know', () => {
    for (const tab of TRAFFIC_TABS) expect(trafficTabOf(`?tab=${tab}`)).toBe(tab);
    expect(trafficTabOf('?tab=nonsense')).toBe('overview');
    expect(trafficTabOf('?tab=')).toBe('overview');
  });

  it('opens the tab of the section a hash points at', () => {
    // Revenue ledger, the tab whose address is still `conversions`.
    expect(trafficTabOf('', '#revenue-ledger-title')).toBe('conversions');
    expect(trafficTabOf('', '#change-revenue-title')).toBe('conversions');
    expect(trafficTabOf('', '#ai-conversions-title')).toBe('conversions');
    expect(trafficTabOf('', '#ai-pipeline-title')).toBe('conversions');
    expect(trafficTabOf('', '#google-search-console-title')).toBe('google');
    expect(trafficTabOf('', '#ai-bots-title')).toBe('bots');
    expect(trafficTabOf('', '#visits')).toBe('visits');
    // Nothing a hash can say beyond the sections opens anything else.
    expect(trafficTabOf('', '#constructor')).toBe('overview');
    expect(trafficTabOf('', '#%E0%A4%A')).toBe('overview');
  });

  it('lets ?tab= win over a hash', () => {
    expect(trafficTabOf('?tab=pages', '#ai-bots-title')).toBe('pages');
  });
});
