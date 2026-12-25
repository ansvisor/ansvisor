import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicDemoSnapshot } from '@/lib/public-demo/snapshot';

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));
vi.mock('./_public-demo', () => ({ PublicDemo: () => null }));

const { default: PublicDemoPage } = await import('./page');

describe('/demo', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('shows the sample on the cloud, asking nobody who they are', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    expect(PublicDemoPage().props.snapshot).toBe(publicDemoSnapshot());
  });

  it('is no page of a self-hosted install', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(() => PublicDemoPage()).toThrow('404');
  });
});
