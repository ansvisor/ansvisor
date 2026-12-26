import { test } from "node:test";
import assert from "node:assert/strict";
import {
  anchorsOf,
  findLine,
  firstSentence,
  scoreOutOf100,
  toFindings,
} from "./diagnostics.mjs";

const fixes = {
  "h1-quality": {
    howToFix: "One H1 per page, descriptive. Includes the topic.",
  },
  "section-answers": {
    howToFix: "Open each section with an answer. Then add detail.",
  },
  "alt-text": {
    howToFix:
      'Add descriptive alt to every meaningful image. Decorative images get alt="".',
  },
  "ai-bot-access": { howToFix: "Allow AI bots in robots.txt." },
  lists: { howToFix: "Use a real list." },
};

test("takes the first sentence of a fix, past e.g. and i.e.", () => {
  assert.equal(firstSentence("Do this. Then that."), "Do this.");
  assert.equal(
    firstSentence(
      "Use valid codes (e.g. en-GB, i.e. a region), include a self link. More.",
    ),
    "Use valid codes (e.g. en-GB, i.e. a region), include a self link.",
  );
  assert.equal(firstSentence("No full stop"), "No full stop");
  assert.equal(firstSentence(undefined), "");
});

test("maps fail to a warning and warn to information, skipping pass, na and site-wide checks", () => {
  const report = {
    signals: [
      {
        key: "h1-quality",
        label: "H1 quality",
        status: "fail",
        evidence: { count: 0 },
      },
      { key: "lists", label: "Lists", status: "warn", evidence: {} },
      { key: "alt-text", label: "Alt-text", status: "pass", evidence: {} },
      { key: "canonical", label: "Canonical", status: "na", evidence: {} },
      { key: "ai-bot-access", label: "AI bots", status: "warn", evidence: {} },
      { key: "unknown-check", label: "Unknown", status: "fail" },
    ],
  };
  assert.deepEqual(
    toFindings(report, { source: "<p>Hi</p>", format: "html", fixes }),
    [
      {
        key: "h1-quality",
        line: 0,
        severity: "warning",
        message: "H1 quality: One H1 per page, descriptive.",
      },
      {
        key: "lists",
        line: 0,
        severity: "information",
        message: "Lists: Use a real list.",
      },
      {
        key: "unknown-check",
        line: 0,
        severity: "warning",
        message: "Unknown",
      },
    ],
  );
});

test("puts a section finding on its heading, not on an earlier mention", () => {
  const html = [
    '<nav><a href="#need">What you need</a></nav>',
    "<h1>Pour-over</h1>",
    '<h2 id="need">',
    "  What you need</h2>",
    "<h2>What you need</h2>",
  ].join("\n");
  const signal = {
    key: "section-answers",
    status: "warn",
    evidence: {
      missing: [{ heading: "What   you need", problem: "no paragraph first" }],
    },
  };
  assert.equal(findLine(html, anchorsOf(signal), "html"), 4);
  const markdown = "See What you need below.\n\n## What you need\n";
  assert.equal(findLine(markdown, anchorsOf(signal), "markdown"), 2);
});

test("finds the element a check is about", () => {
  const html = [
    "<html><head>",
    "<title>Hi</title>",
    '<script type="application/ld+json">{bad</script>',
    "</head><body>",
    '<img src="a.jpg" alt="A kettle">',
    '<img src="b.jpg">',
    "<h1>Coffee in 2019</h1>",
    "</body></html>",
  ].join("\n");
  const line = (key, evidence = {}) =>
    findLine(html, anchorsOf({ key, evidence }), "html");
  assert.equal(line("title-tag"), 1);
  assert.equal(line("json-ld-validity"), 2);
  assert.equal(line("open-graph"), 0);
  assert.equal(line("alt-text"), 5);
  assert.equal(line("h1-quality"), 6);
  assert.equal(line("stale-year", { year: 2019, fields: ["H1"] }), 6);
  assert.equal(
    line("promotional-tone", { top: [{ phrase: "in 2019", count: 1 }] }),
    6,
  );
  assert.equal(line("length", { words: 3 }), 0);
});

test("finds Markdown headings, front matter fields and raw HTML", () => {
  const markdown = [
    "---",
    "title: Coffee guide 2019",
    "description: Short",
    "---",
    "",
    "# Coffee",
    "",
    '<img src="c.jpg">',
  ].join("\n");
  const line = (key, evidence = {}) =>
    findLine(markdown, anchorsOf({ key, evidence }), "markdown");
  assert.equal(line("title-tag"), 1);
  assert.equal(line("meta-description"), 2);
  assert.equal(line("h1-quality"), 5);
  assert.equal(line("stale-year", { year: 2019, fields: ["title"] }), 1);
  assert.equal(line("alt-text"), 7);
  assert.equal(line("json-ld-presence"), 0);
});

test("scores out of 100, or null when nothing was scored", () => {
  assert.equal(scoreOutOf100({ totalScore: 0.7527 }), 75);
  assert.equal(scoreOutOf100({ totalScore: 0 }), 0);
  assert.equal(scoreOutOf100({ totalScore: null }), null);
});
