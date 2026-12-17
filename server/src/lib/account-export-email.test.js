import { describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time.
vi.mock('../config/supabase.js', () => ({ default: {} }));

import { accountExportsUrl, renderAccountExportReadyEmail } from './account-export-email.js';

/** "Your data export is ready" (00642): what it says, in the reader's language. */

const INPUT = {
  orgName: 'Brewline <b>',
  brands: 3,
  rows: 1284310,
  bytes: 27 * 1024 * 1024,
  url: 'https://app.example/dashboard/settings/organization?exports=1',
  keepDays: 7,
};

describe('renderAccountExportReadyEmail', () => {
  it('names the workspace, the brands, rows and size, and links to Settings', () => {
    const { subject, html } = renderAccountExportReadyEmail(INPUT);
    expect(subject).toBe('Your Brewline <b> data export is ready');
    expect(html).toContain('Brewline &lt;b&gt;');
    expect(html).toContain('3 brands · 1,284,310 rows · 27 MB, as a .zip');
    expect(html).toContain('kept for 7 days');
    expect(html).toContain('href="https://app.example/dashboard/settings/organization?exports=1"');
  });

  it('speaks the reader’s language', () => {
    const { subject, html } = renderAccountExportReadyEmail({ ...INPUT, locale: 'tr' });
    expect(subject).toBe('Brewline <b> veri dışa aktarmanız hazır');
    expect(html).toContain('1.284.310 satır');
  });

  it('links to the app’s Settings', () => {
    process.env.PUBLIC_APP_URL = 'https://app.example/x';
    expect(accountExportsUrl()).toBe(
      'https://app.example/dashboard/settings/organization?exports=1',
    );
    delete process.env.PUBLIC_APP_URL;
  });
});
