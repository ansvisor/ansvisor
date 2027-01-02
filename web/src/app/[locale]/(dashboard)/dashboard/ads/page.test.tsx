// @vitest-environment node
import { isValidElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Ads' page (ADS-01), in development: the area with ADS_ENABLED on, for
 * everyone or for no one. Off, the cloud draws the same view in early access
 * and self-hosted it is not found, on the server, before anything is drawn.
 */

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
vi.mock('next/navigation', () => ({ notFound }));
vi.mock('@/lib/access-requests', () => ({ askedForAccess: async () => true }));
vi.mock('./_ads-view', () => ({ AdsView: () => null }));
vi.mock('@/components/early-access/early-access', () => ({ EarlyAccess: () => null }));

const page = await import('./page');
const { AdsView } = await import('./_ads-view');
const { ExampleWords } = await import('@/components/early-access/example-words');
const { EarlyAccess } = await import('@/components/early-access/early-access');

afterEach(() => {
  vi.unstubAllEnvs();
  notFound.mockClear();
});

describe('the Ads page', () => {
  it('is not found self-hosted while ADS_ENABLED is unset', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    vi.stubEnv('ADS_ENABLED', undefined);
    await expect(page.default()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('is not found self-hosted for any value but "true"', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    for (const value of ['', 'false', '1', 'TRUE']) {
      vi.stubEnv('ADS_ENABLED', value);
      await expect(page.default()).rejects.toThrow('NEXT_NOT_FOUND');
    }
  });

  it('draws the early access on the cloud while ADS_ENABLED is off, as in production', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    for (const value of [undefined, '', 'false']) {
      vi.stubEnv('ADS_ENABLED', value);
      const element = await page.default();
      expect(isValidElement(element) && element.type).toBe(EarlyAccess);
      const { area, asked, children } = (
        element as {
          props: {
            area: string;
            asked: boolean;
            children: ReactElement<{ area: string; children: ReactElement }>;
          };
        }
      ).props;
      expect([area, asked, children.type]).toEqual(['ads_access', true, ExampleWords]);
      expect([children.props.area, children.props.children.type]).toEqual(['ads', AdsView]);
    }
    expect(notFound).not.toHaveBeenCalled();
  });

  it('draws the Ads view with ADS_ENABLED on, on the cloud or self-hosted', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('ADS_ENABLED', 'true');
    const element = await page.default();
    expect(notFound).not.toHaveBeenCalled();
    expect(isValidElement(element) && element.type).toBe(AdsView);
  });

  it('reads the flag on each request, never from the build', async () => {
    expect(page.dynamic).toBe('force-dynamic');
  });
});
