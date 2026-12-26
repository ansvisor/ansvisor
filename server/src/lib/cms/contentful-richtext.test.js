import { describe, expect, it } from 'vitest';
import { htmlToRichText } from './contentful-richtext.js';

/** The page's HTML as a Contentful Rich Text document (#2158). */

const t = (value, marks = []) => ({
  nodeType: 'text',
  value,
  marks: marks.map((type) => ({ type })),
  data: {},
});
const b = (nodeType, content, data = {}) => ({ nodeType, data, content });
const p = (...inlines) => b('paragraph', inlines);

describe('htmlToRichText', () => {
  it('keeps headings, paragraphs, marks and links', () => {
    const { document, images } = htmlToRichText(
      '<h2>Why <em>cold</em> brew</h2><p>It is <strong>smooth</strong>, see <a href="https://acme.example/x">the <code>guide</code></a>.</p>',
    );
    expect(images).toBe(0);
    expect(document).toEqual(
      b('document', [
        b('heading-2', [t('Why '), t('cold', ['italic']), t(' brew')]),
        p(
          t('It is '),
          t('smooth', ['bold']),
          t(', see '),
          b('hyperlink', [t('the '), t('guide', ['code'])], { uri: 'https://acme.example/x' }),
          t('.'),
        ),
      ]),
    );
  });

  it('nests lists, keeps quotes to paragraphs and tables to cells', () => {
    const { document } = htmlToRichText(
      '<ul><li>One<ul><li>Inner</li></ul></li><li><p>Two</p></li></ul>' +
        '<blockquote><h3>Said</h3><p>Quote</p></blockquote><hr>' +
        '<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>',
    );
    expect(document.content).toEqual([
      b('unordered-list', [
        b('list-item', [p(t('One')), b('unordered-list', [b('list-item', [p(t('Inner'))])])]),
        b('list-item', [p(t('Two'))]),
      ]),
      b('blockquote', [p(t('Said', ['bold'])), p(t('Quote'))]),
      b('hr', []),
      b('table', [
        b('table-row', [b('table-header-cell', [p(t('A'))])]),
        b('table-row', [b('table-cell', [p(t('1'))])]),
      ]),
    ]);
  });

  it('leaves out scripts and images (counted), and links that lead nowhere', () => {
    const { document, images } = htmlToRichText(
      '<div><img src="https://x/y.png"><p>Text <a href="javascript:alert(1)">here</a></p></div>' +
        '<script type="application/ld+json">{"@type":"Article"}</script><figure><img src="a"><figcaption>Cap</figcaption></figure>',
    );
    expect(images).toBe(2);
    expect(document.content).toEqual([p(t('Text '), t('here')), p(t('Cap'))]);
  });

  it('gives an empty page one empty paragraph, as Contentful wants', () => {
    expect(htmlToRichText('').document).toEqual(b('document', [p(t(''))]));
  });

  it('keeps preformatted code as code, its lines kept', () => {
    expect(htmlToRichText('<pre><code>a\n  b\n</code></pre>').document.content).toEqual([
      p(t('a\n  b', ['code'])),
    ]);
  });
});
