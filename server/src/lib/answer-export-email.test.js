import { describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time.
vi.mock('../config/supabase.js', () => ({ default: {} }));

import { exportsUrl, renderAnswerExportReadyEmail, sizeIn } from './answer-export-email.js';

/** "Your export is ready" (00633): what it says, in the reader's language. */

const INPUT = {
  brandName: 'Acme <b>',
  dayFrom: '2026-11-01',
  dayTo: '2026-11-30',
  rows: 31240,
  bytes: 27 * 1024 * 1024,
  format: 'csv',
  url: 'https://app.example/dashboard/insights?exports=b1',
  keepDays: 7,
};

describe('renderAnswerExportReadyEmail', () => {
  it('names the brand, the range, the answers and the size, and links to the app', () => {
    const { subject, html } = renderAnswerExportReadyEmail(INPUT);
    expect(subject).toBe('Your Acme <b> answer export is ready');
    expect(html).toContain('Acme &lt;b&gt;');
    expect(html).toContain('2026-11-01 to 2026-11-30 · 31,240 answers · 27 MB · CSV');
    expect(html).toContain('kept for 7 days');
    expect(html).toContain('href="https://app.example/dashboard/insights?exports=b1"');
  });

  it('says a file per day comes zipped', () => {
    const { html } = renderAnswerExportReadyEmail({ ...INPUT, layout: 'daily' });
    expect(html).toContain('27 MB · CSV · ZIP');
  });

  it('speaks the reader’s language', () => {
    const { subject, html } = renderAnswerExportReadyEmail({ ...INPUT, locale: 'tr' });
    expect(subject).toBe('Acme <b> cevap dışa aktarmanız hazır');
    expect(html).toContain('31.240 cevap');
  });
});

describe('helpers', () => {
  it('sizes a file in MB or KB', () => {
    expect(sizeIn('en', 1.5 * 1024 * 1024)).toBe('1.5 MB');
    expect(sizeIn('en', 300 * 1024)).toBe('300 KB');
  });

  it('links to the brand’s exports list', () => {
    process.env.PUBLIC_APP_URL = 'https://app.example/x';
    expect(exportsUrl('b 1')).toBe('https://app.example/dashboard/insights?exports=b%201');
    delete process.env.PUBLIC_APP_URL;
  });
});
