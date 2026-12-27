import { describe, expect, it } from 'vitest';
import { htmlToLexical } from './payload-cms-lexical.js';

/** The page's HTML as Payload's rich text, the Lexical editor's saved state (#2162). */

const text = (value, format = 0) => ({
  type: 'text',
  text: value,
  format,
  detail: 0,
  mode: 'normal',
  style: '',
  version: 1,
});
const element = { format: '', indent: 0, version: 1, direction: null };
const children = (html) => htmlToLexical(html).state.root.children;

describe('htmlToLexical', () => {
  it('turns headings, paragraphs, marks, links and quotes into nodes', () => {
    expect(
      children(
        '<h2>Why</h2><p>It is <strong>smooth <em>and</em></strong> <code>x</code>, see <a href="https://a.example/x">this</a>.</p><blockquote><p>One</p><p>Two</p></blockquote><hr>',
      ),
    ).toEqual([
      { ...element, type: 'heading', tag: 'h2', children: [text('Why')] },
      {
        ...element,
        type: 'paragraph',
        textFormat: 0,
        textStyle: '',
        children: [
          text('It is '),
          text('smooth ', 1),
          text('and', 3),
          text(' '),
          text('x', 16),
          text(', see '),
          {
            ...element,
            type: 'link',
            version: 3,
            id: expect.stringMatching(/^[0-9a-f]{24}$/),
            fields: { linkType: 'custom', newTab: false, url: 'https://a.example/x' },
            children: [text('this')],
          },
          text('.'),
        ],
      },
      {
        ...element,
        type: 'quote',
        children: [text('One'), { type: 'linebreak', version: 1 }, text('Two')],
      },
    ]);
  });

  it('keeps an inner list in an item of its own, after the item it belongs to', () => {
    const [list] = children('<ol><li>A<ul><li>B</li></ul></li><li>C</li></ol>');
    expect(list).toMatchObject({ type: 'list', listType: 'number', tag: 'ol', start: 1 });
    expect(list.children).toMatchObject([
      { type: 'listitem', value: 1, indent: 0, children: [text('A')] },
      {
        type: 'listitem',
        value: 2,
        children: [
          {
            type: 'list',
            listType: 'bullet',
            tag: 'ul',
            children: [{ type: 'listitem', value: 1, indent: 1, children: [text('B')] }],
          },
        ],
      },
      { type: 'listitem', value: 2, children: [text('C')] },
    ]);
  });

  it('sends a table as a list, counts the images left out, and is never empty', () => {
    const { state, images } = htmlToLexical(
      '<table><tr><th>Bean</th><th>Roast</th></tr><tr><td>Kona<img src="https://x/k.png"></td><td>Dark</td></tr></table><img src="https://x/y.png">',
    );
    expect(images).toBe(2);
    expect(state.root.children).toHaveLength(1);
    expect(state.root.children[0].children[0].children.map((c) => c.text).join('')).toBe(
      'Bean: Kona · Roast: Dark',
    );
    expect(htmlToLexical('').state.root).toMatchObject({
      type: 'root',
      children: [{ type: 'paragraph', children: [] }],
    });
  });

  it('writes only nodes Payload’s default editor knows', () => {
    const types = new Set();
    const walk = (node) => {
      types.add(node.type);
      (node.children ?? []).forEach(walk);
    };
    walk(
      htmlToLexical(
        '<h1>a</h1><hr><pre>x\ny</pre><script>1</script><iframe src="https://x"></iframe><dl><dt>t</dt><dd>d</dd></dl><ul><li><p>a</p><p>b</p></li></ul><table><tr><td>c</td></tr></table>',
      ).state.root,
    );
    for (const type of types) {
      expect([
        'root',
        'paragraph',
        'heading',
        'text',
        'linebreak',
        'list',
        'listitem',
        'quote',
        'link',
      ]).toContain(type);
    }
  });
});
