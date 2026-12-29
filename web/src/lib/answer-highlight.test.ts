import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import {
  answerHighlightNames,
  hasHighlightNames,
  remarkHighlightNames,
  type HighlightNames,
} from './answer-highlight';
import { highlightSegments, nameSegmenter } from './mention-match';

const CLASS = { brand: 'b', competitor: 'c' };

function render(markdown: string, names: HighlightNames): string {
  return renderToStaticMarkup(
    createElement(
      ReactMarkdown,
      { remarkPlugins: [remarkGfm, remarkHighlightNames({ names, className: CLASS })] },
      markdown,
    ),
  );
}

const brand = (text: string) => `<mark class="b" data-mention="brand">${text}</mark>`;
const rival = (text: string) => `<mark class="c" data-mention="competitor">${text}</mark>`;

describe('nameSegmenter', () => {
  it('matches whole words only, in any case', () => {
    const split = nameSegmenter({ brand: ['Acme'], competitors: ['Crema'] });
    expect(split('ACME and acme, not Acmeville or myacme; crema.')).toEqual([
      { text: 'ACME', kind: 'brand' },
      { text: ' and ' },
      { text: 'acme', kind: 'brand' },
      { text: ', not Acmeville or myacme; ' },
      { text: 'crema', kind: 'competitor' },
      { text: '.' },
    ]);
  });

  it('prefers the longer of two overlapping names', () => {
    const split = nameSegmenter({ brand: ['Apple Music'], competitors: ['Apple'] });
    expect(split('Apple Music beats Apple.')).toEqual([
      { text: 'Apple Music', kind: 'brand' },
      { text: ' beats ' },
      { text: 'Apple', kind: 'competitor' },
      { text: '.' },
    ]);
  });

  it('matches names with punctuation', () => {
    const split = nameSegmenter({ brand: ['AT&T'], competitors: ['T-Mobile', 'acme.com'] });
    expect(split('AT&T vs T-Mobile (see acme.com).').filter((s) => s.kind)).toEqual([
      { text: 'AT&T', kind: 'brand' },
      { text: 'T-Mobile', kind: 'competitor' },
      { text: 'acme.com', kind: 'competitor' },
    ]);
  });

  it('respects word boundaries in Turkish and other non-Latin scripts', () => {
    const split = nameSegmenter({ brand: ['Şık'], competitors: ['Яндекс', '楽天'] });
    expect(split('Şık, Şıklık değil; Яндекс; 楽天市場').filter((s) => s.kind)).toEqual([
      { text: 'Şık', kind: 'brand' },
      { text: 'Яндекс', kind: 'competitor' },
      { text: '楽天', kind: 'competitor' },
    ]);
  });

  it('gives the same result as highlightSegments', () => {
    const names = { brand: ['Acme'], competitors: ['Crema'] };
    const text = 'Acme or Crema';
    expect(nameSegmenter(names)(text)).toEqual(highlightSegments(text, names));
  });

  it('leaves a text whole without names', () => {
    expect(nameSegmenter({ brand: [], competitors: [] })('Text')).toEqual([{ text: 'Text' }]);
    expect(nameSegmenter({ brand: ['Acme'], competitors: [] })('')).toEqual([]);
  });
});

describe('answerHighlightNames', () => {
  it('reads the brand name, its bracket-less name and aliases, and the competitors', () => {
    expect(
      answerHighlightNames({ name: 'Acme (TR)', aliases: ['Acme Store', 'x'] }, [
        { name: 'Crema', domain: 'crema.com' },
        { name: 'acme', domain: null },
      ]),
    ).toEqual({ brand: ['Acme (TR)', 'Acme', 'Acme Store'], competitors: ['Crema', 'crema.com'] });
  });

  it('works without a brand', () => {
    const names = answerHighlightNames(null, []);
    expect(names).toEqual({ brand: [], competitors: [] });
    expect(hasHighlightNames(names)).toBe(false);
  });
});

describe('remarkHighlightNames', () => {
  const names = { brand: ['Acme'], competitors: ['Crema'] };

  it('marks names in paragraphs, bold text, lists and tables', () => {
    const html = render(
      'Acme is **better than Crema**.\n\n- Crema\n\n| Brand |\n| --- |\n| Acme |',
      names,
    );
    expect(html).toContain(
      `<p>${brand('Acme')} is <strong>better than ${rival('Crema')}</strong>.</p>`,
    );
    expect(html).toContain(`<li>${rival('Crema')}</li>`);
    expect(html).toContain(`<td>${brand('Acme')}</td>`);
  });

  it('marks a link label but keeps its address intact', () => {
    const html = render('See [Acme shop](https://acme.com/crema).', names);
    expect(html).toContain(`<a href="https://acme.com/crema">${brand('Acme')} shop</a>`);
  });

  it('marks a site’s first part in an answer that never gives its full name', () => {
    const names = { brand: ['acme.com'], competitors: [] };
    expect(render('Look at **Acme** first.', names)).toContain(brand('Acme'));
    expect(render('Acme of all\n\nSee acme.com.', names)).toBe(
      `<p>Acme of all</p>\n<p>See ${brand('acme.com')}.</p>`,
    );
  });

  it('never marks inside code', () => {
    const html = render('Use `Acme` here.\n\n```\nCrema\n```', names);
    expect(html).toContain('<code>Acme</code>');
    expect(html).toContain('Crema\n</code>');
    expect(html).not.toContain('<mark');
  });

  it('never turns answer text into HTML', () => {
    const html = render('Acme <b>bold</b> &lt;script&gt;', names);
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<script');
  });

  it('leaves the answer as it is without names', () => {
    expect(render('Acme', { brand: [], competitors: [] })).toBe('<p>Acme</p>');
  });

  it('stays quick on a long answer', () => {
    const many = {
      brand: ['Acme', 'Acme Store'],
      competitors: Array.from({ length: 40 }, (_, i) => `Rival ${i}`),
    };
    const long = Array.from({ length: 2000 }, (_, i) => `Acme and Rival ${i % 40} line ${i}.`).join(
      '\n\n',
    );
    const started = performance.now();
    const html = render(long, many);
    expect(performance.now() - started).toBeLessThan(5000);
    expect(html.match(/data-mention="brand"/g)).toHaveLength(2000);
  });
});
