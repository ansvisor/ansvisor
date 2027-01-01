import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { closeDownloads, downloadsClosed, saveBlob } from './download';

const click = vi.fn();

beforeEach(() => {
  click.mockClear();
  vi.stubGlobal('document', { createElement: () => ({ click }) });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(undefined));
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  closeDownloads(null);
  vi.unstubAllGlobals();
});

describe('saving a file', () => {
  it('saves and is logged', () => {
    saveBlob(new Blob(['a']), 'a.csv');
    noteExport('b1', 'prompts', 'csv', 1);
    expect(click).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('is refused while downloads are closed, and not logged as an export', () => {
    const refused = vi.fn();
    closeDownloads(refused);
    expect(downloadsClosed()).toBe(true);
    saveBlob(new Blob(['a']), 'a.csv');
    noteExport('b1', 'prompts', 'csv', 1);
    expect(refused).toHaveBeenCalledOnce();
    expect(click).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('still saves an empty template', () => {
    closeDownloads(vi.fn());
    saveBlob(new Blob(['a']), 'template.csv', { always: true });
    expect(click).toHaveBeenCalledOnce();
  });
});
