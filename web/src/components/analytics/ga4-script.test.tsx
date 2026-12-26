import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ pathname: '/sign-up' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('next/script', () => ({ default: ({ id }: { id: string }) => <i>{id}</i> }));

const { Ga4Script } = await import('./ga4-script');

afterEach(() => vi.unstubAllEnvs());

it('loads on every page of the cloud but the free tools', () => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-TEST1234');
  const at = (pathname: string) => {
    nav.pathname = pathname;
    return renderToStaticMarkup(<Ga4Script />);
  };
  expect(at('/tools/robots-txt-builder')).toBe('');
  expect(at('/tools/robots-txt-builder/tr')).toBe('');
  expect(at('/sign-up')).toContain('ga4-gtag');
  expect(at('/dashboard/tools')).toContain('ga4-gtag');
});
