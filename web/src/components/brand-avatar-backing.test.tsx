import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrandAvatar } from './brand-avatar';

describe('BrandAvatar', () => {
  it('puts every logo on white, so a black or see-through one shows in dark mode', () => {
    const html = renderToStaticMarkup(<BrandAvatar name="Acme" primaryDomain="acme.com" />);
    expect(html).toMatch(/data-slot="avatar"[^>]*class="[^"]*\bbg-white\b/);
  });

  it('gives the border the white backing’s shape, so no white corner shows outside it', () => {
    const html = renderToStaticMarkup(
      <BrandAvatar name="Acme" primaryDomain="acme.com" className="rounded-md" />,
    );
    const avatar = html.match(/data-slot="avatar"[^>]*class="([^"]*)"/)![1].split(' ');
    expect(avatar).toContain('rounded-md');
    expect(avatar).toContain('after:rounded-[inherit]');
    expect(avatar).not.toContain('after:rounded-full');
  });
});
