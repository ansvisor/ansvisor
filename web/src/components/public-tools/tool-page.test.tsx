// @vitest-environment node
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import en from '@/../messages/en.json';
import tr from '@/../messages/tr.json';
import { PUBLIC_TOOLS, publicToolPath, type PublicToolSlug } from '@/lib/public-tools/tools';
import { ToolPage } from './tool-page';

/** What every free tool's page shares: here, the way to the other tools. */

const onError = vi.fn();

function linksOf(slug: PublicToolSlug, locale: 'en' | 'tr', cta?: null) {
  const html = renderToStaticMarkup(
    <ThemeProvider>
      <NextIntlClientProvider
        locale={locale}
        timeZone="UTC"
        messages={locale === 'tr' ? tr : en}
        onError={onError}
      >
        <ToolPage slug={slug} locale={locale} title="Title" subtitle="Subtitle" cta={cta}>
          <p>The tool</p>
        </ToolPage>
      </NextIntlClientProvider>
    </ThemeProvider>,
  );
  return { html, tools: [...html.matchAll(/href="(\/tools\/[^"]+)"/g)].map((m) => m[1]) };
}

describe('the other free tools on a tool’s page', () => {
  it.each(PUBLIC_TOOLS)('$slug links every other tool once, and not itself', ({ slug }) => {
    const { tools } = linksOf(slug, 'en');
    const others = PUBLIC_TOOLS.filter((t) => t.slug !== slug).map((t) => publicToolPath(t.slug));
    expect(tools).toEqual(others);
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps the page’s language, in the addresses and the words', () => {
    const { html, tools } = linksOf('agent-readiness', 'tr');
    expect(tools.every((href) => href.endsWith('/tr'))).toBe(true);
    expect(html).toContain(tr.publicTools.more);
    expect(html).toContain(tr.robotsTool.title);
  });

  it('is there on a page without the sign-up card too', () => {
    const { html, tools } = linksOf('compare-agent-readiness', 'en', null);
    expect(html).not.toContain(en.publicTools.ctaTitle);
    expect(tools).toHaveLength(PUBLIC_TOOLS.length - 1);
  });
});
