import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { BrandAvatar } from './brand-avatar';

describe('BrandAvatar', () => {
  it('puts every logo on white, so a black or see-through one shows in dark mode', () => {
    const html = renderToStaticMarkup(<BrandAvatar name="Acme" primaryDomain="acme.com" />);
    expect(html).toMatch(/data-slot="avatar"[^>]*class="[^"]*\bbg-white\b/);
  });
});
