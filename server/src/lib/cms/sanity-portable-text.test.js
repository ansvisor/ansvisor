import { describe, expect, it } from 'vitest';
import { htmlToPortableText } from './sanity-portable-text.js';

/** The page's HTML as Sanity's Portable Text (#2160). */

/** A block's texts with their marks, without the keys. */
const spans = (block) => block.children.map(({ text, marks }) => [text, ...marks]);

describe('htmlToPortableText', () => {
  it('turns headings, paragraphs, links, quotes and marks into blocks', () => {
    const { blocks } = htmlToPortableText(
      '<h2>Why</h2><p>It is <strong>smooth</strong>, see <a href="https://a.example/x">this <em>one</em></a>.</p><blockquote><p>One</p><p>Two</p></blockquote><hr>',
    );
    expect(blocks).toEqual([
      {
        _type: 'block',
        _key: 'b0',
        style: 'h2',
        markDefs: [],
        children: [{ _type: 'span', _key: 'b0s0', text: 'Why', marks: [] }],
      },
      {
        _type: 'block',
        _key: 'b1',
        style: 'normal',
        markDefs: [{ _type: 'link', _key: 'b1l0', href: 'https://a.example/x' }],
        children: [
          { _type: 'span', _key: 'b1s0', text: 'It is ', marks: [] },
          { _type: 'span', _key: 'b1s1', text: 'smooth', marks: ['strong'] },
          { _type: 'span', _key: 'b1s2', text: ', see ', marks: [] },
          { _type: 'span', _key: 'b1s3', text: 'this ', marks: ['b1l0'] },
          { _type: 'span', _key: 'b1s4', text: 'one', marks: ['em', 'b1l0'] },
          { _type: 'span', _key: 'b1s5', text: '.', marks: [] },
        ],
      },
      expect.objectContaining({ style: 'blockquote' }),
    ]);
    expect(spans(blocks[2])).toEqual([['One'], ['\n'], ['Two']]);
  });

  it('makes a list flat: a block an item, an inner list one level down', () => {
    const { blocks } = htmlToPortableText(
      '<ol><li>A<ul><li>B</li></ul></li><li><p>C</p></li></ol>',
    );
    expect(blocks.map((b) => [b.listItem, b.level, b.children[0].text])).toEqual([
      ['number', 1, 'A'],
      ['bullet', 2, 'B'],
      ['number', 1, 'C'],
    ]);
  });

  it('gives every item of a list its own key', () => {
    const { blocks } = htmlToPortableText(
      '<p><a href="https://a.example">a</a> <a href="https://b.example">b</a></p><p>x</p>',
    );
    for (const list of [blocks, blocks[0].children, blocks[0].markDefs]) {
      expect(new Set(list.map((item) => item._key)).size).toBe(list.length);
    }
  });

  it('sends a table as a list, counts the images left out, and is never empty', () => {
    const { blocks, images } = htmlToPortableText(
      '<table><tr><th>Bean</th><th>Roast</th></tr><tr><td>Kona<img src="https://x/k.png"></td><td>Dark</td></tr></table><img src="https://x/y.png">',
    );
    expect(images).toBe(2);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatchObject({ listItem: 'bullet', level: 1 });
    expect(blocks[0].children.map((c) => c.text).join('')).toBe('Bean: Kona · Roast: Dark');
    expect(spans(htmlToPortableText('').blocks[0])).toEqual([['']]);
  });
});
