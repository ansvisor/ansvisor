import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { faqField, mergeHtml, mergeJsonLd, mergeRichText } = await import('./merge.js');
const { htmlToRichText } = await import('../cms/contentful-richtext.js');

const items = [
  { question: 'Is it quiet?', answer: 'Yes, 45 dB.' },
  { question: 'Does it grind beans?', answer: 'No.' },
];
const faq = { heading: 'Questions', items };

describe('mergeHtml', () => {
  it('adds the FAQ after the page’s words, which stay byte for byte', () => {
    const before = '<p id="">A quiet &amp; small machine.</p><ul><li>Steel</li></ul>';
    const after = mergeHtml(before, faq);
    expect(after.startsWith(before)).toBe(true);
    expect(after).toContain('<h2>Questions</h2>\n<h3>Is it quiet?</h3>\n<p>Yes, 45 dB.</p>');
  });

  it('adds to the FAQ the page has, without repeating its questions', () => {
    const before =
      '<h2>FAQ</h2><h3>Is it quiet?</h3><p>Theirs.</p><h3>Is it heavy?</h3><p>No.</p><h2>Shipping</h2><p>Free.</p>';
    const after = mergeHtml(before, faq);
    expect(after.match(/<h2>/g)).toHaveLength(2);
    expect(after).toContain('Theirs.');
    expect(after).not.toContain('Yes, 45 dB.');
    expect(after.indexOf('grind beans')).toBeLessThan(after.indexOf('Shipping'));
  });

  it('takes out only the questions Ansvisor put there', () => {
    const first = mergeHtml('<p>Words.</p>', faq);
    const mixed = `${first}<h2>Care</h2><h3>Can I wash it?</h3><p>Yes.</p>`;
    const next = mergeHtml(mixed, {
      heading: 'Questions',
      items: [{ question: 'Is there a warranty?', answer: 'Two years.' }],
      earlier: items.map((i) => i.question),
    });
    expect(next).not.toContain('Is it quiet?');
    expect(next).toContain('Can I wash it?');
    expect(next.match(/<h2>Questions<\/h2>/g)).toHaveLength(1);
    expect(next).toContain('Two years.');
  });

  it('is the same after a second send', () => {
    const first = mergeHtml('<p>Words.</p>', faq);
    const again = mergeHtml(first, { ...faq, earlier: items.map((i) => i.question) });
    expect(again.replace(/\s/g, '')).toBe(first.replace(/\s/g, ''));
  });

  it.each(['<figure><img src="x"></figure>', '<div class="embed">x</div>', '<!-- x --><p>a</p>'])(
    'doesn’t write over %s',
    (html) => {
      expect(() => mergeHtml(html, faq)).toThrow(expect.objectContaining({ code: 'complex_body' }));
    },
  );

  it('writes only the questions in a field that is the FAQ', () => {
    expect(mergeHtml('', { ...faq, asFaq: true })).not.toContain('<h2>');
  });
});

describe('mergeRichText', () => {
  it('leaves the document’s other nodes as they are, an embed too', () => {
    const embed = { nodeType: 'embedded-asset-block', data: { target: 1 }, content: [] };
    const doc = { nodeType: 'document', data: {}, content: [embed] };
    const after = mergeRichText(doc, faq);
    expect(after.content[0]).toBe(embed);
    expect(after.content.map((n) => n.nodeType).slice(1, 4)).toEqual([
      'heading-2',
      'heading-3',
      'paragraph',
    ]);
    const again = mergeRichText(after, { ...faq, earlier: items.map((i) => i.question) });
    expect(again.content).toHaveLength(after.content.length);
  });

  it('adds to the FAQ the document has', () => {
    const { document } = htmlToRichText(
      '<h2>FAQ</h2><h3>A one?</h3><p>1</p><h3>A two?</h3><p>2</p><h2>End</h2><p>x</p>',
    );
    const after = mergeRichText(document, faq);
    expect(after.content.filter((n) => n.nodeType === 'heading-2')).toHaveLength(2);
    expect(after.content.at(-2).nodeType).toBe('heading-2');
  });
});

describe('mergeJsonLd', () => {
  const read = (value, over = {}) => JSON.parse(mergeJsonLd(value, { items, ...over }));

  it('makes one, or adds to what is there', () => {
    expect(read('')).toMatchObject({ '@type': 'FAQPage' });
    const both = read('{"@type":"Product","name":"One"}');
    expect(both.map((b) => b['@type'])).toEqual(['Product', 'FAQPage']);
    const graph = read('{"@context":"https://schema.org","@graph":[{"@type":"Product"}]}');
    expect(graph['@graph']).toHaveLength(2);
  });

  it('keeps the page’s own questions and replaces ours', () => {
    const before = JSON.stringify({
      '@type': 'FAQPage',
      mainEntity: [
        { '@type': 'Question', name: 'Is it heavy?' },
        { '@type': 'Question', name: 'Old one?' },
      ],
    });
    const names = read(before, { earlier: ['Old one?'] }).mainEntity.map((q) => q.name);
    expect(names).toEqual(['Is it heavy?', 'Is it quiet?', 'Does it grind beans?']);
  });

  it('leaves what it can’t read alone', () => {
    expect(mergeJsonLd('<script>{}</script>', { items })).toBeNull();
  });
});

describe('faqField', () => {
  const body = { id: 'body', name: 'Body' };
  const extra = { id: 'specs', name: 'Specs' };
  it('takes the FAQ’s own field, then the mapped one, then the only one', () => {
    expect(faqField([body, { id: 'faq-text', name: 'FAQ' }], 'body')).toMatchObject({
      id: 'faq-text',
      asFaq: true,
    });
    expect(faqField([body, extra], 'body')).toMatchObject({ id: 'body', asFaq: false });
    expect(faqField([extra])).toMatchObject({ id: 'specs' });
    expect(() => faqField([body, extra])).toThrow(expect.objectContaining({ code: 'no_field' }));
  });
});
