import { describe, expect, it } from 'vitest';
import { auditContextOf } from './context.js';
import {
  MAX_SECTIONS,
  MAX_TERMS,
  OUTLINE_VERSION,
  pageOutline,
  readOutline,
  safePageOutline,
} from './page-outline.js';

/**
 * The outline an audit keeps of its page (00604): the main content's
 * sections at its h1–h3 headings, each with its heading and word stems, and
 * the stems found only in the menus and footer. Never the page's text.
 */

const ctxOf = (body, title = 'Running shoes | Example Shop') =>
  auditContextOf({
    url: 'https://shop.example/running-shoes',
    statusCode: 200,
    html: `<html lang="en"><head><title>${title}</title></head><body>${body}</body></html>`,
    robotsTxt: null,
    llmsTxt: null,
  });

const PAGE = `
  <nav><a href="/">Home</a><a href="/gift-cards">Gift cards</a></nav>
  <main><article>
    <h1>Running shoes</h1>
    <p>Light and cushioned running shoes for road and trail, picked by our team of runners.</p>
    <h2>Running shoe brands</h2>
    <p>We stock the brands runners ask for most, from racing flats to daily trainers.</p>
    <h2>Trail running shoes</h2>
    <p>Grippy outsoles and waterproof uppers for muddy paths and rocky climbs.</p>
  </article></main>
  <footer><p>Free returns within 30 days. Customer service hotline.</p></footer>`;

describe('pageOutline', () => {
  it('cuts the main content at its headings, each with its stems, the title kept', () => {
    const outline = pageOutline(ctxOf(PAGE));
    expect(outline.v).toBe(OUTLINE_VERSION);
    expect(outline.title).toBe('Running shoes | Example Shop');
    expect(outline.sections.map((s) => [s.level, s.heading])).toEqual([
      [1, 'Running shoes'],
      [2, 'Running shoe brands'],
      [2, 'Trail running shoes'],
    ]);
    const brands = outline.sections[1];
    expect(brands.terms).toEqual(expect.arrayContaining(['running', 'shoe', 'brand', 'racing']));
  });

  it('keeps the words found only outside the main content apart, as rest', () => {
    const outline = pageOutline(ctxOf(PAGE));
    expect(outline.rest).toEqual(expect.arrayContaining(['return', 'custome']));
    const main = outline.sections.flatMap((s) => s.terms);
    for (const term of outline.rest) expect(main).not.toContain(term);
  });

  it('keeps stems and headings only, never the page’s sentences', () => {
    const stored = JSON.stringify(pageOutline(ctxOf(PAGE)));
    expect(stored).not.toContain('picked by our team');
    expect(stored).not.toContain('Free returns');
  });

  it('stays small on a long page', () => {
    const sections = Array.from(
      { length: MAX_SECTIONS + 20 },
      (_, i) =>
        `<h2>Section heading number ${i}</h2><p>${Array.from({ length: 200 }, (_, j) => `word${i}x${j}`).join(' ')}</p>`,
    ).join('');
    const outline = pageOutline(ctxOf(`<main><article><h1>Long</h1>${sections}</article></main>`));
    expect(outline.sections.length).toBeLessThanOrEqual(MAX_SECTIONS);
    expect(outline.sections.flatMap((s) => s.terms).length).toBeLessThanOrEqual(MAX_TERMS);
  });

  it('is null for a page with no text, and never throws', () => {
    expect(pageOutline(ctxOf('', ''))).toBeNull();
    expect(safePageOutline({ url: 'https://shop.example/' })).toBeNull();
  });
});

describe('readOutline', () => {
  it('reads a stored outline back as sets', () => {
    const outline = readOutline(JSON.parse(JSON.stringify(pageOutline(ctxOf(PAGE)))));
    expect(outline.sections[1].terms.has('brand')).toBe(true);
    expect(outline.rest.has('return')).toBe(true);
  });

  it('reads none for another version or something else', () => {
    expect(readOutline(null)).toBeNull();
    expect(readOutline({ v: OUTLINE_VERSION + 1, sections: [] })).toBeNull();
    expect(readOutline('outline')).toBeNull();
  });
});
