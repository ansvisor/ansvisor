// Run with: node --test integrations/google-sheets/
//
// Fixture field names follow the live responses of /api/v1/visibility-summary,
// competitor-comparison, prompt-performance, citations and brands
// (web/src/lib/mcp/data.ts and docs/api-reference/openapi.yaml). They were
// checked against that source, not against a running install.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./Helpers.js");

const TODAY = new Date("2026-12-23T15:30:00Z");
const BRAND_ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

test("parsePeriod: Nd is the last N UTC days, today included", () => {
  assert.deepEqual(h.parsePeriod("30d", TODAY), {
    date_from: "2026-11-24",
    date_to: "2026-12-23",
  });
  assert.deepEqual(h.parsePeriod("1d", TODAY), {
    date_from: "2026-12-23",
    date_to: "2026-12-23",
  });
  assert.deepEqual(h.parsePeriod(" 7D ", TODAY), {
    date_from: "2026-12-17",
    date_to: "2026-12-23",
  });
});

test("parsePeriod: empty means the default, 30d", () => {
  assert.deepEqual(h.parsePeriod("", TODAY), h.parsePeriod("30d", TODAY));
  assert.deepEqual(
    h.parsePeriod(undefined, TODAY),
    h.parsePeriod("30d", TODAY),
  );
});

test("parsePeriod: all has no dates", () => {
  assert.deepEqual(h.parsePeriod("all", TODAY), {});
  assert.deepEqual(h.parsePeriod("ALL", TODAY), {});
});

test("parsePeriod: a day range, with : or ..", () => {
  const want = { date_from: "2026-11-01", date_to: "2026-11-30" };
  assert.deepEqual(h.parsePeriod("2026-11-01:2026-11-30", TODAY), want);
  assert.deepEqual(h.parsePeriod("2026-11-01..2026-11-30", TODAY), want);
  assert.deepEqual(h.parsePeriod("2026-11-01 : 2026-11-30", TODAY), want);
});

test("parsePeriod: clear errors for bad periods", () => {
  assert.throws(() => h.parsePeriod("0d", TODAY), /between 1d and 400d/);
  assert.throws(() => h.parsePeriod("401d", TODAY), /between 1d and 400d/);
  assert.throws(() => h.parsePeriod("month", TODAY), /Unknown period/);
  assert.throws(
    () => h.parsePeriod("2026-02-30:2026-03-01", TODAY),
    /Unknown period/,
  );
  assert.throws(
    () => h.parsePeriod("2026-12-01:2026-11-01", TODAY),
    /first day is after its last day/,
  );
});

test("buildUrl: encodes, sorts and leaves out empty params", () => {
  assert.equal(
    h.buildUrl("https://app.ansvisor.com/", "/api/v1/citations", {
      brand_id: BRAND_ID,
      date_to: undefined,
      date_from: "",
      source_filter: "all",
      limit: 10,
      region: null,
    }),
    "https://app.ansvisor.com/api/v1/citations?brand_id=" +
      BRAND_ID +
      "&limit=10&source_filter=all",
  );
  assert.equal(
    h.buildUrl("https://app.ansvisor.com", "/api/v1/brands", {}),
    "https://app.ansvisor.com/api/v1/brands",
  );
  assert.equal(
    h.buildUrl("http://localhost:3000", "/api/v1/x", { q: "a b&c" }),
    "http://localhost:3000/api/v1/x?q=a%20b%26c",
  );
});

test("resolveBrandId: an id as it is, a name from the brand list", () => {
  const brands = [
    { id: "id-acme", name: "Acme" },
    { id: "id-rival", name: "Rival Co" },
  ];
  assert.equal(h.resolveBrandId(BRAND_ID.toUpperCase(), []), BRAND_ID);
  assert.equal(h.resolveBrandId("acme", brands), "id-acme");
  assert.equal(h.resolveBrandId("  Rival Co ", brands), "id-rival");
});

test("resolveBrandId: clear errors for a missing or unknown brand", () => {
  assert.throws(() => h.resolveBrandId("", []), /Give a brand/);
  assert.throws(() => h.resolveBrandId(undefined, []), /Give a brand/);
  assert.throws(
    () => h.resolveBrandId("Nobody", [{ id: "x", name: "Acme" }]),
    /Brand "Nobody" not found/,
  );
});

test("parseLimit and parseChoice", () => {
  assert.equal(h.parseLimit("", 10, 100), 10);
  assert.equal(h.parseLimit(25, 10, 100), 25);
  assert.throws(() => h.parseLimit(0, 10, 100), /1 to 100/);
  assert.throws(() => h.parseLimit(2.5, 10, 100), /1 to 100/);
  assert.throws(() => h.parseLimit(201, 10, 200), /1 to 200/);
  assert.equal(
    h.parseChoice("", h.PROMPT_SORTS, "visibility", "Sort"),
    "visibility",
  );
  assert.equal(
    h.parseChoice("Mentions", h.PROMPT_SORTS, "visibility", "Sort"),
    "mentions",
  );
  assert.throws(
    () => h.parseChoice("best", h.PROMPT_SORTS, "visibility", "Sort"),
    /Sort must be one of: visibility, mentions/,
  );
});

const summary = {
  brand: { id: BRAND_ID, name: "Acme" },
  totals: {
    resultCount: 120,
    avgVisibility: 41,
    totalMentions: 87,
    totalCitations: 23,
    aiVisibilityScore: 38.6,
  },
  topCompetitors: [],
};

test("summary → visibility, mentions and citations", () => {
  assert.equal(h.visibilityFromSummary(summary), 38.6);
  assert.equal(h.mentionsFromSummary(summary), 87);
  assert.equal(h.citationsFromSummary(summary), 23);
});

test("summary with no answers → empty visibility, not 0", () => {
  const empty = { totals: { aiVisibilityScore: null, totalMentions: 0 } };
  assert.equal(h.visibilityFromSummary(empty), "");
  assert.equal(h.mentionsFromSummary(empty), 0);
  assert.equal(h.visibilityFromSummary({}), "");
});

const comparison = {
  share_of_voice: {
    overall_sov_pct: 31.4,
    by_platform: [
      {
        platform: "chatgpt",
        model_used: "gpt-5",
        brand_mentions: 10,
        competitor_mentions: 30,
        sov_pct: 25,
      },
      {
        platform: "chatgpt",
        model_used: "gpt-4o",
        brand_mentions: 5,
        competitor_mentions: 5,
        sov_pct: 50,
      },
      {
        platform: "perplexity",
        model_used: "sonar",
        brand_mentions: 0,
        competitor_mentions: 0,
        sov_pct: 0,
      },
    ],
  },
};

test("comparison → overall share of voice", () => {
  assert.equal(h.shareOfVoiceFromComparison(comparison), 31.4);
  assert.equal(h.shareOfVoiceFromComparison(comparison, ""), 31.4);
});

test("comparison → one platform's share of voice, its models added up", () => {
  // chatgpt: 15 brand of 50 mentions = 30%.
  assert.equal(h.shareOfVoiceFromComparison(comparison, "ChatGPT"), 30);
  assert.equal(h.shareOfVoiceFromComparison(comparison, "perplexity"), 0);
  assert.equal(h.shareOfVoiceFromComparison(comparison, "gemini"), "");
});

test("brands → table", () => {
  assert.deepEqual(
    h.brandsTable({
      brands: [
        { id: "a", name: "Acme", region: "US", is_demo: false },
        { id: "d", name: "Demo", region: null, is_demo: true },
      ],
    }),
    [
      ["Brand", "Brand ID", "Region", "Demo"],
      ["Acme", "a", "US", ""],
      ["Demo", "d", "", "yes"],
    ],
  );
  assert.deepEqual(h.brandsTable({ brands: [] }), [
    ["Brand", "Brand ID", "Region", "Demo"],
  ]);
});

test("prompt-performance → table", () => {
  assert.deepEqual(
    h.promptsTable({
      prompts: [
        {
          prompt_id: "p1",
          prompt_text: "best crm for startups",
          topic_name: null,
          result_count: 14,
          avg_visibility: 62,
          total_mentions: 9,
          total_citations: 3,
          avg_competitor_score: 40,
        },
      ],
    }),
    [
      ["Prompt", "Topic", "Avg visibility", "Mentions", "Citations", "Answers"],
      ["best crm for startups", "", 62, 9, 3, 14],
    ],
  );
});

test("citations → top domains table", () => {
  assert.deepEqual(
    h.topDomainsTable({
      top_domains: [
        {
          domain: "example.com",
          category: "editorial",
          total_citations: 12,
          results_citing: 8,
          usage_pct: 6.7,
          models: [],
          article_types: [],
        },
      ],
    }),
    [
      ["Domain", "Source type", "Citations", "Answers citing", "Usage %"],
      ["example.com", "editorial", 12, 8, 6.7],
    ],
  );
});

test("errorMessageFor: key, brand, rate limit and API errors", () => {
  assert.match(h.errorMessageFor(401, ""), /rejected the API key/);
  assert.match(h.errorMessageFor(404, ""), /Brand not found/);
  assert.match(h.errorMessageFor(429, ""), /Too many requests/);
  assert.equal(
    h.errorMessageFor(
      400,
      '{"error":"limit must be a number between 1 and 100"}',
    ),
    "Ansvisor: limit must be a number between 1 and 100",
  );
  assert.equal(
    h.errorMessageFor(403, '{"error":"plan_limit","message":"Upgrade."}'),
    "Ansvisor: Upgrade.",
  );
  assert.match(h.errorMessageFor(500, "<html>"), /API error \(500\)/);
});
