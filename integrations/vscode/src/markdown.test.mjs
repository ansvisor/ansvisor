import { test } from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, splitFrontMatter } from "./markdown.mjs";

test("reads one-line front matter values, quoted or not", () => {
  const { data, body } = splitFrontMatter(
    "---\ntitle: \"Brew: a guide\"\ndescription: Short one # a comment\ntags:\n  - coffee\nauthor: 'Ann O''Neil'\n---\nBody\n",
  );
  assert.deepEqual(data, {
    title: "Brew: a guide",
    description: "Short one",
    author: "Ann O'Neil",
  });
  assert.equal(body, "Body\n");
});

test("leaves a file without front matter as it is", () => {
  const { data, body } = splitFrontMatter("# Title\n\n---\n");
  assert.deepEqual(data, {});
  assert.equal(body, "# Title\n\n---\n");
});

test("front matter title becomes the <title> and the H1, description the meta description", () => {
  const html = markdownToHtml(
    '---\ntitle: Brewing <coffee> & tea\ndescription: A "short" guide\n---\n\nIntro.\n\n## Steps\n\n- One\n- Two\n',
  );
  assert.match(html, /<title>Brewing &lt;coffee&gt; &amp; tea<\/title>/);
  assert.match(
    html,
    /<meta name="description" content="A &quot;short&quot; guide">/,
  );
  assert.match(
    html,
    /<main>\n<h1>Brewing &lt;coffee&gt; &amp; tea<\/h1>\n<p>Intro.<\/p>/,
  );
  assert.match(html, /<h2>Steps<\/h2>/);
  assert.match(html, /<ul>\n<li>One<\/li>\n<li>Two<\/li>\n<\/ul>/);
});

test("keeps the body’s own H1 instead of adding a second one", () => {
  const html = markdownToHtml(
    "---\ntitle: Page title\n---\n# Body heading\n\nText.\n",
  );
  assert.equal(html.match(/<h1>/g).length, 1);
  assert.match(html, /<h1>Body heading<\/h1>/);
  assert.match(html, /<title>Page title<\/title>/);
});

test("renders GitHub tables, links and images", () => {
  const html = markdownToHtml(
    "| A | B |\n| - | - |\n| 1 | 2 |\n\n[SCA](https://sca.coffee/) ![A kettle](k.jpg)\n",
  );
  assert.match(html, /<table>/);
  assert.match(html, /<a href="https:\/\/sca.coffee\/">SCA<\/a>/);
  assert.match(html, /<img src="k.jpg" alt="A kettle">/);
});

test("drops MDX import and export lines but keeps the text", () => {
  const source =
    "import Chart from './chart'\nexport const meta = {}\n\n# Title\n\nText about imports.\n";
  const html = markdownToHtml(source, { mdx: true });
  assert.doesNotMatch(html, /import Chart|export const/);
  assert.match(html, /<p>Text about imports.<\/p>/);
  assert.match(markdownToHtml(source), /import Chart/);
});
