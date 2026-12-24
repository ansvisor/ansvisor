import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { auditHtml } from "../../../packages/audit/index.js";
import { checkDocument, formatOf, pageUrl } from "./check.mjs";

const fixture = (name) =>
  readFile(new URL(`../fixtures/${name}`, import.meta.url), "utf8");

test("knows which files to check", () => {
  assert.equal(formatOf("html", "/site/index.html"), "html");
  assert.equal(formatOf("plaintext", "/site/old.HTM"), "html");
  assert.equal(formatOf("markdown", "/docs/guide.md"), "markdown");
  assert.equal(formatOf("plaintext", "/docs/guide.markdown"), "markdown");
  assert.equal(formatOf("markdown", "/docs/page.mdx"), "mdx");
  assert.equal(formatOf("mdx", "/docs/page"), "mdx");
  assert.equal(formatOf("javascript", "/src/app.js"), null);
});

test("checks a file as a page under the site URL", () => {
  assert.equal(
    pageUrl("", "docs/guide.md"),
    "https://example.invalid/docs/guide.md",
  );
  assert.equal(
    pageUrl("https://example.com/blog", "a b.html"),
    "https://example.com/blog/a%20b.html",
  );
  assert.equal(
    pageUrl("ftp://example.com/", "x.html"),
    "https://example.invalid/x.html",
  );
  assert.equal(
    pageUrl("not a url", "x.html"),
    "https://example.invalid/x.html",
  );
});

test("an HTML file gets the same score as the offline audit, with findings on their lines", async () => {
  const text = await fixture("landing.html");
  const url = "https://example.invalid/landing.html";
  const { score, findings } = await checkDocument({
    text,
    format: "html",
    url,
  });
  const report = await auditHtml({ url, html: text });
  assert.equal(score, Math.round(report.totalScore * 100));
  const lines = text.split("\n");
  const lineOf = (key) => lines[findings.find((f) => f.key === key).line];
  assert.match(lineOf("title-tag"), /<title>Coffee<\/title>/);
  assert.match(lineOf("alt-text"), /<img src="grinder.jpg">/);
  assert.match(lineOf("stale-year"), /<h1>.*2019/);
  assert.match(lineOf("meta-description"), /<head>/);
  assert.ok(!findings.some((f) => f.key === "ai-bot-access"));
  assert.ok(
    findings.every((f) => f.message.length > 0 && !f.message.includes("\n")),
  );
});

test("a Markdown file is checked as rendered HTML, with findings on its own lines", async () => {
  const text = await fixture("guide.md");
  const { score, findings } = await checkDocument({
    text,
    format: "markdown",
    url: "https://example.invalid/guide.md",
  });
  assert.equal(typeof score, "number");
  const keys = new Set(findings.map((f) => f.key));
  // The front matter gives the page its title, H1 and description.
  for (const key of ["title-tag", "h1-quality", "meta-description", "lists"])
    assert.ok(!keys.has(key), key);
  const section = findings.find((f) => f.key === "section-answers");
  assert.equal(text.split("\n")[section.line], "## What you need");
});
