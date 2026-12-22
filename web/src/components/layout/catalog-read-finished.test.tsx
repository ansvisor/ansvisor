import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { CatalogReadRow } from '@/lib/actions/catalog';

/**
 * "Product catalog import finished", on any dashboard page, when a catalog
 * read this browser started finishes (00656); nothing read while none is
 * waited for.
 */

const { readCatalogReads, push, toast } = vi.hoisted(() => ({
  readCatalogReads: vi.fn(),
  push: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock('@/lib/actions/catalog', () => ({ readCatalogReads }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('sonner', () => ({ toast }));

const { CatalogReadFinished, CATALOG_HREF } = await import('./catalog-read-finished');
const { catalogReadWaits, waitForCatalogRead } = await import('@/lib/catalog-reads');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const row = (over: Partial<CatalogReadRow> = {}): CatalogReadRow => ({
  id: 's1',
  brandId: 'b1',
  syncStartedAt: null,
  lastSyncedAt: '2026-12-22T10:01:00Z',
  lastStatus: 'ok',
  lastError: null,
  products: 1240,
  categories: 38,
  ...over,
});

let container: HTMLDivElement;
let root: Root;

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <CatalogReadFinished />
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  window.localStorage.clear();
  readCatalogReads.mockReset();
  push.mockReset();
  toast.success.mockReset();
  toast.error.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('CatalogReadFinished', () => {
  it('reads nothing while no read is waited for', async () => {
    await render();
    expect(readCatalogReads).not.toHaveBeenCalled();
  });

  it('says a finished import, with its products and categories and the ways on', async () => {
    waitForCatalogRead({ sourceId: 's1', brandId: 'b1', at: Date.now(), before: null });
    readCatalogReads.mockResolvedValue([row()]);
    await render();
    expect(readCatalogReads).toHaveBeenCalledWith(['s1']);
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      'Product catalog import finished',
      expect.objectContaining({
        description:
          '1,240 products in 38 categories. Catalog suggestions come with the next list.',
        action: expect.objectContaining({ label: 'Write suggestions' }),
        cancel: expect.objectContaining({ label: 'Open catalog' }),
      }),
    );
    const options = toast.success.mock.calls[0][1];
    options.action.onClick();
    expect(push).toHaveBeenLastCalledWith('/dashboard/prompts/suggestions');
    options.cancel.onClick();
    expect(push).toHaveBeenLastCalledWith(CATALOG_HREF);
    expect(catalogReadWaits()).toEqual([]);
  });

  it('keeps waiting while the read runs', async () => {
    waitForCatalogRead({ sourceId: 's1', brandId: 'b1', at: Date.now(), before: null });
    readCatalogReads.mockResolvedValue([
      row({ syncStartedAt: '2026-12-22T10:00:00Z', lastSyncedAt: null, lastStatus: null }),
    ]);
    await render();
    expect(toast.success).not.toHaveBeenCalled();
    expect(catalogReadWaits().map((w) => w.sourceId)).toEqual(['s1']);
  });

  it("says a read that failed, with why, and stops waiting for a source that's gone", async () => {
    waitForCatalogRead({ sourceId: 's1', brandId: 'b1', at: Date.now(), before: null });
    waitForCatalogRead({ sourceId: 's2', brandId: 'b1', at: Date.now(), before: null });
    readCatalogReads.mockResolvedValue([
      row({ lastStatus: 'failed', lastError: 'The feed took too long to answer.' }),
    ]);
    await render();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      'Product catalog import failed',
      expect.objectContaining({ description: 'The feed took too long to answer.' }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(catalogReadWaits()).toEqual([]);
  });
});
