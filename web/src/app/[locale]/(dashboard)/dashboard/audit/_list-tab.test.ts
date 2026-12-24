import { describe, expect, it } from 'vitest';
import { parseAuditTab, withAuditTab } from './_list-tab';

describe('parseAuditTab', () => {
  it('reads the three tabs and nothing else', () => {
    expect(parseAuditTab('overview')).toBe('overview');
    expect(parseAuditTab('pages')).toBe('pages');
    expect(parseAuditTab('issues')).toBe('issues');
    expect(parseAuditTab(null)).toBeNull();
    expect(parseAuditTab('settings')).toBeNull();
  });

  it('opens Issues from the address the Opportunities list had', () => {
    expect(parseAuditTab('opportunities')).toBe('issues');
  });
});

describe('withAuditTab', () => {
  it('sets the tab and keeps the rest of the address', () => {
    expect(withAuditTab('https://app.example.com/dashboard/audit', 'pages')).toBe(
      '/dashboard/audit?tab=pages',
    );
    expect(
      withAuditTab('https://app.example.com/tr/dashboard/audit?tab=pages&x=1#top', 'issues'),
    ).toBe('/tr/dashboard/audit?tab=issues&x=1#top');
  });

  it('leaves the tab out for Overview, the page as it opens', () => {
    expect(withAuditTab('https://app.example.com/dashboard/audit?tab=issues&x=1', 'overview')).toBe(
      '/dashboard/audit?x=1',
    );
  });
});
