// @vitest-environment node
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider } from 'next-themes';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import en from '@/../messages/en.json';
import tr from '@/../messages/tr.json';
import { PUBLIC_TOOLS, publicToolPath, type PublicToolSlug } from '@/lib/public-tools/tools';
import { scriptJson } from '@/lib/public-tools/structured-data';
import { TOOL_WORDS } from '@/lib/public-tools/words';
import { ToolPage } from './tool-page';

/** What every free tool's page shares: the logo, what search engines read, the other tools. */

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

describe('what a tool’s page says about itself', () => {
  const plain = (html: string) =>
    html
      .replace(/<script.*?<\/script>/g, '')
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&');
  const graphOf = (html: string) => {
    const [, json] = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)!;
    return JSON.parse(json)['@graph'];
  };

  it.each(PUBLIC_TOOLS)('$slug: how it works and its answers, below the tool', ({ slug }) => {
    const { html } = linksOf(slug, 'en');
    const { search, questions } = TOOL_WORDS[slug];
    const words = en.toolSearch[search];
    // Every question that has words is shown.
    expect(Object.keys(words.faq)).toEqual([...questions]);
    const [app, crumbs, faq] = graphOf(html);
    expect(faq.mainEntity).toHaveLength(questions.length);
    const text = plain(html);
    expect(text.indexOf('The tool')).toBeLessThan(text.indexOf(en.toolSearch.how));
    for (const step of Object.values(words.how)) expect(text).toContain(step);
    for (const { name, acceptedAnswer } of faq.mainEntity) {
      expect(text).toContain(`<h3 class="font-medium">${name}</h3>`);
      expect(text).toContain(acceptedAnswer.text);
    }
    const url = `https://app.ansvisor.com${publicToolPath(slug)}`;
    expect(app).toMatchObject({ '@type': 'WebApplication', name: words.name, url });
    expect(app.offers.price).toBe('0');
    expect(JSON.stringify(app)).not.toMatch(/aggregateRating|"review/i);
    expect(crumbs.itemListElement.map((c: { item: string }) => c.item)).toEqual([
      'https://www.ansvisor.com',
      url,
    ]);
    expect(onError).not.toHaveBeenCalled();
  });

  it('asks no question on two pages', () => {
    const asked = PUBLIC_TOOLS.flatMap(({ slug }) =>
      Object.values(en.toolSearch[TOOL_WORDS[slug].search].faq).map((q) => q.question),
    );
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('speaks the page’s language, in the structured data too', () => {
    const { html } = linksOf('feed-checker', 'tr');
    const [app, , faq] = graphOf(html);
    expect(app).toMatchObject({ inLanguage: 'tr', name: tr.toolSearch.feed.name });
    expect(app.url).toMatch(/\/tools\/feed-checker\/tr$/);
    expect(faq.mainEntity[0].name).toBe(tr.toolSearch.feed.faq.fields.question);
  });

  it('leaves no way out of the script tag', () => {
    const json = scriptJson({ a: '</script><script>x' });
    expect(json).not.toContain('<');
    expect(JSON.parse(json)).toEqual({ a: '</script><script>x' });
  });

  it('shows the logo with the name, linking to the website', () => {
    const { html } = linksOf('agent-readiness', 'en');
    const [, brand] = html.match(/<a href="https:\/\/www\.ansvisor\.com"[^>]*>(.*?)<\/a>/)!;
    expect(brand).toContain('/logo_light_gold.svg');
    expect(brand).toContain('/logo_dark_gold.svg');
    expect(brand.replace(/<[^>]+>/g, '')).toBe('Ansvisor');
  });
});
