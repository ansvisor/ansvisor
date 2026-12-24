import { describe, expect, it } from 'vitest';
import {
  FRAMEWORKS,
  defaultSettings,
  frontMatter,
  githubSettings,
  htmlToMarkdown,
  liveUrlOf,
  pageFile,
  pathOf,
  pathProblem,
} from './github-markdown.js';

/**
 * A page as a Markdown file for GitHub (#3473): its path stays in the folder
 * picked, its front matter can't add keys, and its body has nothing a site's
 * build would run.
 */

const settings = defaultSettings({ branch: 'main', domain: 'acme.com' });

describe('pathOf / pathProblem', () => {
  it('fills the tokens', () => {
    expect(pathOf(settings, { slug: 'cold-brew', date: '2027-01-12' })).toBe(
      'src/content/blog/cold-brew.md',
    );
    expect(
      pathOf(
        { folder: '_posts/{year}/{month}', fileName: '{date}-{slug}.md' },
        { slug: 'cold-brew', date: '2027-01-12' },
      ),
    ).toBe('_posts/2027/01/2027-01-12-cold-brew.md');
  });

  it('refuses a path out of the folder, into a hidden one, or not Markdown', () => {
    const bad = (s) => pathProblem({ ...settings, ...s });
    expect(bad({ folder: '../secrets' })).toBeTruthy();
    expect(bad({ folder: '.github/workflows' })).toBeTruthy();
    expect(bad({ folder: 'docs/.vitepress' })).toBeTruthy();
    expect(bad({ folder: '/etc' })).toBeTruthy();
    expect(bad({ folder: 'a\\b' })).toBeTruthy();
    expect(bad({ fileName: '{slug}.yml' })).toMatch(/\.md or \.mdx/);
    expect(bad({ fileName: 'index.md' })).toMatch(/\{slug\}/);
    expect(bad({ fileName: 'a/{slug}.md' })).toBeTruthy();
    expect(bad({ liveUrl: 'javascript:alert(1)' })).toBeTruthy();
    expect(bad({})).toBeNull();
    expect(bad({ folder: '', fileName: '{slug}.mdx' })).toBeNull();
    expect(bad({ folder: 'content/posts/{slug}', fileName: 'index.md' })).toBeNull();
  });

  it('refuses a slug that would leave the folder', () => {
    expect(() => pathOf(settings, { slug: '..', date: '2027-01-12' })).toThrow();
    expect(() => pathOf(settings, { slug: '.env', date: '2027-01-12' })).toThrow();
  });

  it('every framework preset is valid', () => {
    for (const framework of Object.keys(FRAMEWORKS)) {
      const s = defaultSettings({ branch: 'main', framework });
      expect(githubSettings.safeParse(s).success).toBe(true);
      expect(pathProblem(s)).toBeNull();
    }
  });

  it('takes only branch names git does', () => {
    const ok = (branch) => githubSettings.safeParse({ ...settings, branch }).success;
    expect(ok('main')).toBe(true);
    expect(ok('release/2027')).toBe(true);
    expect(ok('a..b')).toBe(false);
    expect(ok('a b')).toBe(false);
    expect(ok('/main')).toBe(false);
    expect(ok('main.lock')).toBe(false);
  });
});

describe('liveUrlOf', () => {
  it('fills the address, http(s) only', () => {
    expect(liveUrlOf('https://acme.com/blog/{slug}', { slug: 'x', date: '2027-01-12' })).toBe(
      'https://acme.com/blog/x',
    );
    expect(() => liveUrlOf('ftp://acme.com/{slug}', { slug: 'x', date: '2027-01-12' })).toThrow();
  });
});

describe('frontMatter', () => {
  it('quotes every value, so none can add a key or end the block', () => {
    const text = frontMatter(settings.keys, {
      title: 'Cold brew: "the guide"\n---\nadmin: true',
      description: 'Short',
      date: '2027-01-12',
      author: null,
      slug: 'cold-brew',
    });
    expect(text).toBe(
      '---\ntitle: "Cold brew: \\"the guide\\"\\n---\\nadmin: true"\ndescription: "Short"\npubDate: "2027-01-12"\n---\n',
    );
  });

  it('leaves out a field whose key is empty', () => {
    expect(
      frontMatter(
        { title: 't', description: '', date: '', author: '', slug: '' },
        {
          title: 'A',
          description: 'B',
        },
      ),
    ).toBe('---\nt: "A"\n---\n');
  });

  it('takes only plain YAML keys', () => {
    const keys = { ...settings.keys, title: 'title: x\nadmin' };
    expect(githubSettings.safeParse({ ...settings, keys }).success).toBe(false);
  });
});

describe('htmlToMarkdown', () => {
  it('turns the page into Markdown', () => {
    const html = `<h2>What flat feet need</h2><p>Flat feet need <strong>support</strong>, see <a href="https://acme.com/t">trail</a>.</p>
<ul><li>Arch support<ul><li>Firm</li></ul></li><li>A stable heel</li></ul>
<ol><li>One</li><li>Two</li></ol>
<blockquote><p>Quote</p></blockquote>
<pre><code class="language-js">const a = 1;</code></pre>
<table><tr><th>Shoe</th><th>Price</th></tr><tr><td>A | B</td><td>$140</td></tr></table>
<p><img src="https://acme.com/a.png" alt="Shoe"></p><hr>`;
    expect(htmlToMarkdown(html)).toBe(
      [
        '## What flat feet need',
        'Flat feet need **support**, see [trail](https://acme.com/t).',
        '- Arch support\n  - Firm\n- A stable heel',
        '1. One\n2. Two',
        '> Quote',
        '```js\nconst a = 1;\n```',
        '| Shoe | Price |\n| --- | --- |\n| A \\| B | $140 |',
        '![Shoe](https://acme.com/a.png)',
        '---',
      ].join('\n\n'),
    );
  });

  it('keeps no raw HTML, script or unsafe link', () => {
    const md = htmlToMarkdown(
      '<p>a &lt;b&gt; <a href="javascript:alert(1)">x</a></p><script>alert(1)</script><script type="application/ld+json">{}</script><iframe src="https://e.com"></iframe>',
    );
    expect(md).toBe('a &lt;b&gt; x');
  });

  it('in MDX, escapes what MDX would run', () => {
    const md = htmlToMarkdown(
      '<p>import x from "y"</p><p>export const a = 1</p><p>Price {price} and &lt;Comp /&gt;</p>',
      { mdx: true },
    );
    expect(md).toBe(
      '&#105;mport x from "y"\n\n&#101;xport const a = 1\n\nPrice \\{price\\} and &lt;Comp /&gt;',
    );
    // Plain Markdown leaves braces alone.
    expect(htmlToMarkdown('<p>{a}</p>')).toBe('{a}');
  });

  it("doesn't let text start a heading or a list", () => {
    expect(htmlToMarkdown('<p># not a heading</p><p>1. not a list</p><p>- nor this</p>')).toBe(
      '\\# not a heading\n\n1\\. not a list\n\n\\- nor this',
    );
  });

  it('keeps an & that reads as text', () => {
    expect(htmlToMarkdown('<p>Tom &amp; Jerry &amp;amp;</p>')).toBe('Tom & Jerry &amp;amp;');
  });
});

describe('pageFile', () => {
  it('is the front matter, then the body', () => {
    expect(
      pageFile(
        { title: 'Cold brew', metaDescription: 'How to', author: 'Jane', slug: 'cold-brew' },
        settings,
        { html: '<p>Hi</p>', date: '2027-01-12', mdx: false },
      ),
    ).toBe(
      '---\ntitle: "Cold brew"\ndescription: "How to"\npubDate: "2027-01-12"\nauthor: "Jane"\n---\n\nHi\n',
    );
  });
});
