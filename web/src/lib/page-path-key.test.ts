import { describe, expect, it } from 'vitest';
import { pagePathKey } from './page-path-key';

describe('pagePathKey: lower(normalize_page_path(url))', () => {
  it('drops the host, query, fragment and trailing slash, and lowercases', () => {
    expect(pagePathKey('https://www.Acme.com/Guides/Boots/?utm_source=x#top')).toBe(
      '/guides/boots',
    );
    expect(pagePathKey('/Shop//')).toBe('/shop');
  });

  it('names the home page "/"', () => {
    expect(pagePathKey('https://acme.com')).toBe('/');
    expect(pagePathKey('https://acme.com/?a=1')).toBe('/');
  });

  it('decodes escapes, and keeps a broken one as written', () => {
    expect(pagePathKey('https://acme.com/caf%C3%A9/')).toBe('/café');
    expect(pagePathKey('https://acme.com/100%/')).toBe('/100%');
  });
});
