// @vitest-environment node
import { isValidElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Ads' page (ADS-01), in development: the area with ADS_ENABLED on, for
 * everyone or for no one. Off, the cloud draws its early access (Contact us)
 * and self-hosted it is not found, on the server, before anything is drawn.
 */

const notFound = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
);
vi.mock('next/navigation', () => ({ notFound }));
vi.mock('./_ads-view', () => ({ AdsView: () => null }));
vi.mock('./_early-access', () => ({ AdsEarlyAccess: () => null }));

const page = await import('./page');
const { AdsView } = await import('./_ads-view');
const { AdsEarlyAccess } = await import('./_early-access');

afterEach(() => {
  vi.unstubAllEnvs();
  notFound.mockClear();
});

describe('the Ads page', () => {
  it('is not found self-hosted while ADS_ENABLED is unset', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    vi.stubEnv('ADS_ENABLED', undefined);
    expect(() => page.default()).toThrow('NEXT_NOT_FOUND');
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it('is not found self-hosted for any value but "true"', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    for (const value of ['', 'false', '1', 'TRUE']) {
      vi.stubEnv('ADS_ENABLED', value);
      expect(() => page.default()).toThrow('NEXT_NOT_FOUND');
    }
  });

  it('draws the early access on the cloud while ADS_ENABLED is off, as in production', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    for (const value of [undefined, '', 'false']) {
      vi.stubEnv('ADS_ENABLED', value);
      const element = page.default();
      expect(isValidElement(element) && element.type).toBe(AdsEarlyAccess);
    }
    expect(notFound).not.toHaveBeenCalled();
  });

  it('draws the Ads view with ADS_ENABLED on, on the cloud or self-hosted', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('ADS_ENABLED', 'true');
    const element = page.default();
    expect(notFound).not.toHaveBeenCalled();
    expect(isValidElement(element) && element.type).toBe(AdsView);
  });

  it('reads the flag on each request, never from the build', () => {
    expect(page.dynamic).toBe('force-dynamic');
  });
});
