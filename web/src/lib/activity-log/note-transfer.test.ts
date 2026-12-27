// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noteExport } from './note-transfer';

/** Telling the activity log about a file the browser saved never gets in the way (#3891). */

afterEach(() => vi.unstubAllGlobals());

describe('noteExport', () => {
  it('sends the kind, format and rows, and outlives the page', () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    noteExport('b1', 'prompts', 'csv', 12);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/activity/transfers');
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body as string)).toEqual({
      direction: 'export',
      brandId: 'b1',
      kind: 'prompts',
      format: 'csv',
      rows: 12,
    });
  });

  it('never throws, and sends nothing without a brand', async () => {
    const fetch = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', fetch);
    expect(() => noteExport('b1', 'prompts', 'csv')).not.toThrow();
    vi.stubGlobal('fetch', () => {
      throw new Error('no fetch');
    });
    expect(() => noteExport('b1', 'prompts', 'csv')).not.toThrow();
    vi.stubGlobal('fetch', fetch);
    noteExport(null, 'prompts', 'csv');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
