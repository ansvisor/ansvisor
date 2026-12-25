import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => ({ pathname: '/sign-up' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));
vi.mock('@vercel/analytics/next', () => ({ Analytics: () => <i>analytics</i> }));

const { PageAnalytics } = await import('./page-analytics');

it('runs on every page but the public demo and the free tools', () => {
  const at = (pathname: string) => {
    nav.pathname = pathname;
    return renderToStaticMarkup(<PageAnalytics />);
  };
  expect(at('/demo')).toBe('');
  expect(at('/en/demo')).toBe('');
  expect(at('/tools/robots-txt-builder')).toBe('');
  expect(at('/tools/robots-txt-builder/tr')).toBe('');
  expect(at('/sign-up')).toContain('analytics');
  expect(at('/dashboard/demo')).toContain('analytics');
});
