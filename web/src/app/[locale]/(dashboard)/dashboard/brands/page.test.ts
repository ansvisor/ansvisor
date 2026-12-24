import { beforeEach, describe, expect, it, vi } from 'vitest';

const redirect = vi.fn();
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirect(url),
}));

import BrandsPage from './page';
import OldBrandSettingsPage from './[id]/settings/page';

const open = (id: string, search: { tab?: string | string[] } = {}) =>
  OldBrandSettingsPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search) });

describe('the old brand routes', () => {
  beforeEach(() => redirect.mockClear());

  it('sends /dashboard/brands to Settings › Brands', () => {
    BrandsPage();
    expect(redirect).toHaveBeenCalledWith('/dashboard/settings/brands');
  });

  it("sends a brand's old settings to its page in Settings › Brands", async () => {
    await open('b1');
    expect(redirect).toHaveBeenCalledWith('/dashboard/settings/brands/b1');
  });

  it('keeps the tab the old link named', async () => {
    await open('b1', { tab: 'tracking' });
    expect(redirect).toHaveBeenCalledWith('/dashboard/settings/brands/b1?tab=tracking');
  });

  it('drops a repeated tab, and keeps an odd id inside its own path segment', async () => {
    await open('a/b?c', { tab: ['facts', 'people'] });
    expect(redirect).toHaveBeenCalledWith('/dashboard/settings/brands/a%2Fb%3Fc');
  });
});
