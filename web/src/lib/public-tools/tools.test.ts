// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));

const { TRANSLATED_LOCALES } = await import('@/i18n/locales');
const { PUBLIC_TOOLS, isPublicToolPath, publicToolAt, publicToolPath, toolShareImage } =
  await import('./tools');
const { TOOL_WORDS } = await import('./words');
const { openPublicTool, publicToolMetadata } = await import('./page');
const { default: robots } = await import('@/app/robots');
const { default: sitemap } = await import('@/app/sitemap');

afterEach(() => vi.unstubAllEnvs());

/** The app's addresses that must stay out of search. */
const CLOSED = [
  '/',
  '/dashboard',
  '/dashboard/tools/robots-txt-builder',
  '/demo',
  '/sign-in',
  '/sign-up',
  '/share/report/abc',
  '/invite/abc',
  '/tools',
  '/toolset',
  '/api/public/x',
];

/** Whether robots.txt lets a crawler read an address: the longest rule wins, Allow a tie. */
function mayCrawl(pathname: string): boolean {
  const [rule] = [robots().rules].flat();
  const longest = (rules: string | string[] | undefined) =>
    Math.max(
      -1,
      ...[rules ?? []]
        .flat()
        .filter((r) => pathname.startsWith(r))
        .map((r) => r.length),
    );
  return longest(rule.allow) >= longest(rule.disallow);
}

describe('a tool’s addresses', () => {
  it('has one per language, English without a code', () => {
    expect(publicToolPath('robots-txt-builder')).toBe('/tools/robots-txt-builder');
    expect(publicToolPath('robots-txt-builder', 'pt-BR')).toBe('/tools/robots-txt-builder/pt-br');
    for (const { slug } of PUBLIC_TOOLS) {
      for (const locale of TRANSLATED_LOCALES) {
        expect(publicToolAt(publicToolPath(slug, locale))).toEqual({ slug, locale });
      }
    }
    expect(publicToolAt('/en/tools/robots-txt-builder/tr')?.locale).toBe('tr');
  });

  it('is none for another language, a second part, an unknown tool or another page', () => {
    for (const p of [
      '/tools/robots-txt-builder/xx',
      '/tools/robots-txt-builder/en',
      '/tools/robots-txt-builder/tr/x',
      '/tools/unknown',
      '/tools',
      '/dashboard/tools/robots-txt-builder',
      null,
    ]) {
      expect(publicToolAt(p), String(p)).toBeNull();
    }
  });

  it('opens on the cloud only, in a language it has', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    expect(openPublicTool(undefined)).toBe('en');
    expect(openPublicTool(['zh-cn'])).toBe('zh-CN');
    expect(() => openPublicTool(['xx'])).toThrow('404');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(() => openPublicTool(undefined)).toThrow('404');
  });
});

describe('search engines', () => {
  it('may read the tools in every language, and nothing else of the app', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    for (const { slug } of PUBLIC_TOOLS) {
      for (const locale of TRANSLATED_LOCALES) {
        expect(mayCrawl(publicToolPath(slug, locale))).toBe(true);
      }
    }
    for (const p of [...CLOSED, '/tools/unknown']) expect(mayCrawl(p), p).toBe(false);
  });

  it('may fetch a shared comparison’s picture, which social sites show (#3848)', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    expect(mayCrawl('/api/public/agent-readiness/compare/x/image')).toBe(true);
    expect(mayCrawl('/api/public/agent-readiness')).toBe(false);
  });

  it('find every tool in every language in the sitemap, and nothing else (#3837)', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.com/');
    expect(robots().sitemap).toBe('https://app.example.com/sitemap.xml');
    expect(mayCrawl('/sitemap.xml')).toBe(true);
    const pages = sitemap();
    expect(pages.map((p) => p.url)).toEqual(
      PUBLIC_TOOLS.flatMap(({ slug }) =>
        TRANSLATED_LOCALES.map((l) => `https://app.example.com${publicToolPath(slug, l)}`),
      ),
    );
    for (const { url, alternates } of pages) {
      const { pathname } = new URL(url);
      expect(mayCrawl(pathname)).toBe(true);
      // The same set the page itself names, whole addresses here.
      const { slug, locale } = publicToolAt(pathname)!;
      const own = publicToolMetadata(slug, locale, { title: 'T', description: 'D' });
      const named = own.alternates?.languages as Record<string, string>;
      expect(alternates?.languages).toEqual(
        Object.fromEntries(
          Object.entries(named).map(([code, p]) => [code, `https://app.example.com${p}`]),
        ),
      );
    }
  });

  it('find no sitemap on a self-hosted install', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(() => sitemap()).toThrow('404');
  });

  it('may fetch each tool’s share image, 1200×630 and small', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const dir = path.resolve(__dirname, '../../../public');
    expect(readdirSync(path.join(dir, 'og/tools')).sort()).toEqual(
      PUBLIC_TOOLS.map((t) => `${t.slug}.png`).sort(),
    );
    for (const { slug } of PUBLIC_TOOLS) {
      const image = toolShareImage(slug);
      expect(mayCrawl(image)).toBe(true);
      const { width, height, size } = await sharp(readFileSync(path.join(dir, image))).metadata();
      expect([width, height]).toEqual([1200, 630]);
      expect(size).toBeLessThan(100_000);
    }
  });

  it.each(TRANSLATED_LOCALES)('read a title and description that fit, in %s', (locale) => {
    const { toolSearch } = JSON.parse(
      readFileSync(path.resolve(__dirname, `../../../messages/${locale}.json`), 'utf8'),
    ) as { toolSearch: Record<string, { title: string; description: string }> };
    const words = PUBLIC_TOOLS.map(({ slug }) => toolSearch[TOOL_WORDS[slug].search]);
    for (const { title, description } of words) {
      expect(`${title} | Ansvisor`.length, title).toBeLessThanOrEqual(62);
      expect(description.length, description).toBeLessThanOrEqual(155);
    }
    expect(new Set(words.map((w) => w.title)).size).toBe(words.length);
  });

  it('are told not to index a page that says nothing itself (app/layout.tsx)', () => {
    const layout = readFileSync(path.resolve(__dirname, '../../app/layout.tsx'), 'utf8');
    expect(layout).toMatch(/robots: \{\s*index: false,\s*follow: false,/);
  });

  it('may read nothing of a self-hosted install', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    expect(robots()).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] });
  });

  it('are told not to index every address but those under /tools/ (vercel.json)', () => {
    const { headers } = JSON.parse(
      readFileSync(path.resolve(__dirname, '../../../vercel.json'), 'utf8'),
    ) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const rule = headers.find((h) => h.headers.some((x) => x.key === 'X-Robots-Tag'))!;
    expect(rule.headers[0].value).toContain('noindex');
    const closed = (p: string) => new RegExp(`^${rule.source}$`).test(p);
    for (const p of CLOSED) expect(closed(p), p).toBe(true);
    for (const { slug } of PUBLIC_TOOLS) {
      for (const locale of TRANSLATED_LOCALES) {
        expect(closed(publicToolPath(slug, locale))).toBe(false);
      }
    }
  });

  it('are told by a tool’s page to index it, and where its other languages are', () => {
    const words = { title: 'T', description: 'D' };
    const tr = publicToolMetadata('robots-txt-builder', 'tr', words);
    expect(tr).toMatchObject({ ...words, robots: { index: true, follow: true } });
    expect(tr.alternates?.canonical).toBe('/tools/robots-txt-builder/tr');
    const images = [{ url: '/og/tools/robots-txt-builder.png', width: 1200, height: 630 }];
    expect(tr.openGraph?.images).toEqual(images);
    expect(tr.twitter).toMatchObject({ card: 'summary_large_image', images });
    const languages = tr.alternates?.languages as Record<string, string>;
    expect(Object.keys(languages).sort()).toEqual([...TRANSLATED_LOCALES, 'x-default'].sort());
    expect(languages['x-default']).toBe('/tools/robots-txt-builder');
    expect(languages.en).toBe('/tools/robots-txt-builder');
    // Every language names the same set, as hreflang needs.
    for (const locale of TRANSLATED_LOCALES) {
      const { alternates } = publicToolMetadata('robots-txt-builder', locale, words);
      expect(alternates?.languages).toEqual(languages);
      expect(alternates?.canonical).toBe(languages[locale]);
    }
  });
});

it('keeps analytics off everything under /tools/, and only there', () => {
  expect(isPublicToolPath('/tools/robots-txt-builder/tr')).toBe(true);
  expect(isPublicToolPath('/en/tools/robots-txt-builder')).toBe(true);
  for (const p of ['/tools', '/sign-up', '/dashboard/tools/x', null]) {
    expect(isPublicToolPath(p), String(p)).toBe(false);
  }
});
