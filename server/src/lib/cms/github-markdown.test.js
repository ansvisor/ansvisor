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

  it('keeps what a step holds inside the step', () => {
    const html = `<ol>
<li><p>Install it</p><ul><li><p>On Mac</p></li><li><p>On Linux</p></li></ul></li>
<li><p>Run it</p><pre><code class="language-bash">npm install

npm start</code></pre></li>
<li><p>Open it</p><p>On port 3000.</p><blockquote><p>Or 3001.</p></blockquote><img src="https://acme.com/a.png" alt="Shot"></li>
</ol>`;
    expect(htmlToMarkdown(html)).toBe(
      [
        '1. Install it\n   - On Mac\n   - On Linux',
        '2. Run it',
        '   ```bash\n   npm install\n\n   npm start\n   ```',
        '3. Open it',
        '   On port 3000.',
        '   > Or 3001.',
        '   ![Shot](https://acme.com/a.png)',
      ].join('\n\n'),
    );
    expect(htmlToMarkdown('<ul><li><pre><code>a&#13;b</code></pre></li></ul>')).toBe(
      '- ```\n  a\n  b\n  ```',
    );
  });

  it("indents a list in a list to where the item's text starts", () => {
    const nine = '<li>Step</li>'.repeat(9);
    const ten = '<li>Ten<ol><li>First</li><li>Then<ul><li>Last</li></ul></li></ol></li>';
    expect(htmlToMarkdown(`<ol>${nine}${ten}</ol>`)).toMatch(
      /\n9\. Step\n10\. Ten\n {4}1\. First\n {4}2\. Then\n {7}- Last$/,
    );
    // A list put straight into a list, as some editors do, belongs to the item before it.
    expect(
      htmlToMarkdown('<ul><li>One</li><ul><li>Under one</li></ul><li></li><li>Two</li></ul>'),
    ).toBe('- One\n  - Under one\n- &nbsp;\n- Two');
  });

  it("starts a numbered list at the page's number", () => {
    const list = (start) => `<ol start="${start}"><li>One</li><li>Two</li></ol>`;
    expect(htmlToMarkdown(list(4))).toBe('4. One\n5. Two');
    // Right under a line of text only a list from 1 can start.
    expect(htmlToMarkdown(`<ul><li>Text${list(4)}</li></ul>`)).toBe('- Text\n\n  4. One\n  5. Two');
    // Markdown takes nine digits.
    expect(htmlToMarkdown(list(999999999))).toBe('1. One\n2. Two');
  });

  it('keeps an image in the line of text it is in', () => {
    const icon = '<img src="https://acme.com/a.png" alt="Gear">';
    expect(htmlToMarkdown(`<ul><li>Click ${icon} to <!-- -->save</li><li>Done</li></ul>`)).toBe(
      '- Click ![Gear](https://acme.com/a.png) to save\n- Done',
    );
    // With no text beside them, images are paragraphs of their own.
    expect(htmlToMarkdown(`${icon}${icon}`)).toBe(
      '![Gear](https://acme.com/a.png)\n\n![Gear](https://acme.com/a.png)',
    );
  });

  it("keeps the words of a list in a table's cell apart", () => {
    const cell = '<ul><li>One</li><li>Two</li></ul>';
    expect(htmlToMarkdown(`<table><tr><td>Has</td><td>${cell}</td></tr></table>`)).toBe(
      '| Has | One Two |\n| --- | --- |',
    );
  });

  describe('in a line of text', () => {
    const line = (html) => htmlToMarkdown(`<p>${html}</p>`);
    /** A character written so that Markdown takes it for punctuation. */
    const ref = (char) => `&#${char.codePointAt(0)};`;

    it('puts the spaces at the edges of bold, italic and links outside them', () => {
      expect(line('<strong>Note: </strong>This is free.')).toBe('**Note:** This is free.');
      expect(line('Read<em> this </em>first')).toBe('Read _this_ first');
      expect(line('See<a href="https://acme.com"> the site </a>now')).toBe(
        'See [the site](https://acme.com) now',
      );
    });

    it('keeps bold and italic working beside a letter', () => {
      expect(line('이것은<strong>중요</strong>합니다')).toBe('이것은**중요**합니다');
      // Next to a letter, ** with a bracket or a quote inside it shows its asterisks.
      expect(line('<strong>가격(월)</strong>은')).toBe(`**가격(월)**${ref('은')}`);
      expect(line('これは<strong>「重要」</strong>です')).toBe(
        `これ${ref('は')}**「重要」**${ref('で')}す`,
      );
      // So does one with a symbol there, in some readers.
      expect(line('<strong>10€</strong>부터')).toBe(`**10€**${ref('부')}터`);
      expect(line('un<em>believ</em>able')).toBe(`u${ref('n')}_believ_${ref('a')}ble`);
    });

    it('keeps bold and italic working beside and inside each other', () => {
      expect(line('<strong>Bold</strong><em>italic</em>')).toBe(
        `**Bol${ref('d')}**_${ref('i')}talic_`,
      );
      expect(line('x<b>a</b><i>b</i>')).toBe(`${ref('x')}**${ref('a')}**_${ref('b')}_`);
      expect(line('<strong>All <b>bold</b> and <em>both</em></strong>')).toBe(
        '**All bold and _both_**',
      );
      expect(line('<strong>One<br><br>two</strong>')).toBe('**One**\n\n**two**');
    });

    it('keeps bold out of the link a reader makes of a web or mail address', () => {
      expect(line('<strong>https://acme.com/a</strong>.')).toBe('**https://acme.com/a**.');
      expect(line('<strong>https://acme.com/a</strong>에서')).toBe(
        `**https${ref(':')}//acme.com/a**에서`,
      );
      expect(line('은<strong>www.acme.com</strong>에서')).toBe(`은**www${ref('.')}acme.com**에서`);
      expect(line('<strong>team@acme.com</strong>으로')).toBe('**team@acme.com**으로');
      expect(line('<strong>(us)</strong>team@acme.com')).toBe(
        `**(us)**${ref('t')}eam${ref('@')}acme.com`,
      );
    });

    it('keeps code, links and images whole', () => {
      expect(line('<code>npm\n  start</code>')).toBe('`npm start`');
      // The backticks of two code spans side by side would run together.
      expect(line('<b><code>npm </code></b><b><code>start</code></b>')).toBe('**`npm start`**');
      expect(line('<a href="/x">One<br><br>two</a>')).toBe('[One  \ntwo](/x)');
      expect(line('<img src="/a.png" alt="A\n\nshot">')).toBe('![A shot](/a.png)');
      // An exclamation mark right before a link would make it an image.
      expect(line('New!<a href="/x">See it</a>')).toBe('New\\![See it](/x)');
    });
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
    // A line after a line break can start code too.
    expect(htmlToMarkdown('<p>Next<br><br>import x<br>export y</p>', { mdx: true })).toBe(
      'Next\n\n&#105;mport x  \n&#101;xport y',
    );
  });

  it("doesn't let text start a heading or a list", () => {
    expect(htmlToMarkdown('<p># not a heading</p><p>1. not a list</p><p>- nor this</p>')).toBe(
      '\\# not a heading\n\n1\\. not a list\n\n\\- nor this',
    );
    // Nor after a line break.
    expect(htmlToMarkdown('<p>Total<br>- 5 EUR<br>1. a month<br>---</p>')).toBe(
      'Total  \n\\- 5 EUR  \n1\\. a month  \n\\---',
    );
    expect(htmlToMarkdown('<figcaption>One<br>- two</figcaption>')).toBe('_One  \n\\- two_');
    expect(htmlToMarkdown('<dl><dt>Term</dt><dd>- what it is</dd></dl>')).toBe(
      '**Term**  \n\\- what it is',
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
