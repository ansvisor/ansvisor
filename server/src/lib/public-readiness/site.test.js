import { describe, expect, it } from 'vitest';
import { onSite, siteOf } from './site.js';

describe('siteOf', () => {
  it.each([
    ['Brewline.example', 'brewline.example'],
    [' https://www.brewline.example/shop?a=1#b ', 'brewline.example'],
    ['http://shop.brewline.example:80/', 'shop.brewline.example'],
    ['brewline.example.', 'brewline.example'],
    ['bücher.example', 'xn--bcher-kva.example'],
  ])('reads %s as %s', (typed, site) => expect(siteOf(typed)).toBe(site));

  it.each([
    ...['', '   ', null, 42, {}, 'brewline', 'a b.example', 'x'.repeat(301)],
    ...['localhost', 'http://localhost:3000', 'printer.local', 'api.internal', 'nas.home.arpa'],
    ...['127.0.0.1', '10.0.0.8', '192.168.1.10', '169.254.169.254', '2130706433', '0x7f.1'],
    ...['8.8.8.8', '[::1]', 'http://[::ffff:127.0.0.1]/', '[2606:4700::1111]'],
    ...['ftp://brewline.example', 'file:///etc/passwd', 'javascript:alert(1)'],
    ...['https://user:pass@brewline.example', 'brewline.example:8080'],
  ])('refuses %j', (typed) => expect(() => siteOf(typed)).toThrow());
});

describe('onSite', () => {
  it('takes the host, its www. and its subdomains, either way', () => {
    expect(onSite('brewline.example', 'www.brewline.example')).toBe(true);
    expect(onSite('brewline.example', 'shop.brewline.example')).toBe(true);
    expect(onSite('shop.brewline.example', 'brewline.example')).toBe(true);
  });
  it('takes no other site, however alike its name', () => {
    expect(onSite('brewline.example', 'notbrewline.example')).toBe(false);
    expect(onSite('brewline.example', 'brewline.example.evil.test')).toBe(false);
  });
});
