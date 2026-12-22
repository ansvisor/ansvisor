/**
 * Pure helpers for the Ansvisor Google Sheets functions.
 *
 * No Apps Script services here (no UrlFetchApp, CacheService, ...), so the
 * same file runs in Apps Script and under `node --test` (Helpers.test.js).
 * Apps Script loads every .js file of the project into one global scope;
 * Node reads the `module.exports` at the bottom.
 */

var DEFAULT_PERIOD = "30d";
/** The longest "Nd" period accepted: about 13 months, the answers kept. */
var MAX_PERIOD_DAYS = 400;

var UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

var PROMPT_SORTS = ["visibility", "mentions", "citations", "appearances"];
var CITATION_SOURCES = ["all", "owned", "competitor", "external"];

/** A UTC day as YYYY-MM-DD. */
function formatDay(date) {
  return date.toISOString().slice(0, 10);
}

function isValidDay(text) {
  if (!DAY_PATTERN.test(text)) return false;
  var parsed = new Date(text + "T00:00:00Z");
  return !isNaN(parsed.getTime()) && formatDay(parsed) === text;
}

/**
 * A period argument → the API's date_from / date_to.
 *
 * - "30d" (any 1–400 days): the last N UTC days, today included.
 * - "2026-11-01:2026-11-30" (or "..") : those days, both included.
 * - "all": no dates, every answer kept.
 * - empty: the default, "30d".
 *
 * Throws an Error with a message for the cell on anything else.
 */
function parsePeriod(period, today) {
  var text =
    period === undefined || period === null || period === ""
      ? DEFAULT_PERIOD
      : String(period).trim().toLowerCase();

  if (text === "all") return {};

  var days = /^(\d+)d$/.exec(text);
  if (days) {
    var count = Number(days[1]);
    if (count < 1 || count > MAX_PERIOD_DAYS) {
      throw new Error(
        "Period must be between 1d and " + MAX_PERIOD_DAYS + "d.",
      );
    }
    var end = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );
    var start = new Date(end.getTime() - (count - 1) * 86400000);
    return { date_from: formatDay(start), date_to: formatDay(end) };
  }

  var range = /^(\d{4}-\d{2}-\d{2})\s*(?::|\.\.)\s*(\d{4}-\d{2}-\d{2})$/.exec(
    text,
  );
  if (range && isValidDay(range[1]) && isValidDay(range[2])) {
    if (range[1] > range[2]) {
      throw new Error("The period's first day is after its last day.");
    }
    return { date_from: range[1], date_to: range[2] };
  }

  throw new Error(
    'Unknown period "' +
      period +
      '". Use "7d", "30d", "all" or "2026-11-01:2026-11-30".',
  );
}

/** An /api/v1 URL; empty, null and undefined params are left out. */
function buildUrl(baseUrl, path, params) {
  var query = [];
  var names = Object.keys(params || {}).sort();
  for (var i = 0; i < names.length; i++) {
    var value = params[names[i]];
    if (value === undefined || value === null || value === "") continue;
    query.push(
      encodeURIComponent(names[i]) + "=" + encodeURIComponent(String(value)),
    );
  }
  return (
    baseUrl.replace(/\/+$/, "") +
    path +
    (query.length ? "?" + query.join("&") : "")
  );
}

function isBrandId(text) {
  return UUID_PATTERN.test(String(text || "").trim());
}

/**
 * The brand argument → a brand id. An id is used as it is; a name is looked
 * up (case ignored) in GET /api/v1/brands' list.
 */
function resolveBrandId(brandArg, brands) {
  var text = String(
    brandArg === undefined || brandArg === null ? "" : brandArg,
  ).trim();
  if (!text) {
    throw new Error(
      "Give a brand: its name or id. =ANSVISOR_BRANDS() lists them.",
    );
  }
  if (isBrandId(text)) return text.toLowerCase();
  var wanted = text.toLowerCase();
  var list = brands || [];
  for (var i = 0; i < list.length; i++) {
    if (
      String(list[i].name || "")
        .trim()
        .toLowerCase() === wanted
    ) {
      return list[i].id;
    }
  }
  throw new Error(
    'Brand "' +
      text +
      '" not found for this API key. =ANSVISOR_BRANDS() lists them.',
  );
}

/** A whole number between min and max, or the fallback when empty. */
function parseLimit(value, fallback, max) {
  if (value === undefined || value === null || value === "") return fallback;
  var number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw new Error("Limit must be a whole number from 1 to " + max + ".");
  }
  return number;
}

function parseChoice(value, choices, fallback, label) {
  if (value === undefined || value === null || value === "") return fallback;
  var text = String(value).trim().toLowerCase();
  if (choices.indexOf(text) === -1) {
    throw new Error(label + " must be one of: " + choices.join(", ") + ".");
  }
  return text;
}

/** A number for a cell; "" when the API has none (no answers yet). */
function cellNumber(value) {
  if (value === undefined || value === null || value === "") return "";
  var number = Number(value);
  return isNaN(number) ? "" : number;
}

/** visibility-summary → the AI Visibility Score (0–100), as the dashboard shows it. */
function visibilityFromSummary(summary) {
  return cellNumber(
    summary && summary.totals && summary.totals.aiVisibilityScore,
  );
}

function mentionsFromSummary(summary) {
  return cellNumber(summary && summary.totals && summary.totals.totalMentions);
}

function citationsFromSummary(summary) {
  return cellNumber(summary && summary.totals && summary.totals.totalCitations);
}

/**
 * competitor-comparison → share of voice in percent (0–100). With a platform
 * (e.g. "chatgpt"), its rows of `by_platform` are added up first: one
 * platform can have several models.
 */
function shareOfVoiceFromComparison(comparison, platform) {
  var sov = (comparison && comparison.share_of_voice) || {};
  var wanted = String(platform || "")
    .trim()
    .toLowerCase();
  if (!wanted) return cellNumber(sov.overall_sov_pct);

  var brandMentions = 0;
  var competitorMentions = 0;
  var found = false;
  var rows = sov.by_platform || [];
  for (var i = 0; i < rows.length; i++) {
    var rowPlatform = String(rows[i].platform || "").toLowerCase();
    if (rowPlatform !== wanted) continue;
    found = true;
    brandMentions += Number(rows[i].brand_mentions) || 0;
    competitorMentions += Number(rows[i].competitor_mentions) || 0;
  }
  if (!found) return "";
  var total = brandMentions + competitorMentions;
  return total > 0 ? Math.round((brandMentions / total) * 1000) / 10 : 0;
}

/** GET /api/v1/brands → a table with a header row. */
function brandsTable(response) {
  var rows = [["Brand", "Brand ID", "Region", "Demo"]];
  var brands = (response && response.brands) || [];
  for (var i = 0; i < brands.length; i++) {
    rows.push([
      brands[i].name || "",
      brands[i].id || "",
      brands[i].region || "",
      brands[i].is_demo ? "yes" : "",
    ]);
  }
  return rows;
}

/** prompt-performance → a table with a header row. */
function promptsTable(response) {
  var rows = [
    ["Prompt", "Topic", "Avg visibility", "Mentions", "Citations", "Answers"],
  ];
  var prompts = (response && response.prompts) || [];
  for (var i = 0; i < prompts.length; i++) {
    var p = prompts[i];
    rows.push([
      p.prompt_text || "",
      p.topic_name || "",
      cellNumber(p.avg_visibility),
      cellNumber(p.total_mentions),
      cellNumber(p.total_citations),
      cellNumber(p.result_count),
    ]);
  }
  return rows;
}

/** citations → the top cited domains as a table with a header row. */
function topDomainsTable(response) {
  var rows = [
    ["Domain", "Source type", "Citations", "Answers citing", "Usage %"],
  ];
  var domains = (response && response.top_domains) || [];
  for (var i = 0; i < domains.length; i++) {
    var d = domains[i];
    rows.push([
      d.domain || "",
      d.category || "",
      cellNumber(d.total_citations),
      cellNumber(d.results_citing),
      cellNumber(d.usage_pct),
    ]);
  }
  return rows;
}

/** The API's `{ "error": "…" }` text, if the body has one. */
function apiErrorText(body) {
  try {
    var parsed = JSON.parse(body);
    if (parsed && typeof parsed.error === "string") {
      return typeof parsed.message === "string" ? parsed.message : parsed.error;
    }
  } catch (e) {
    // Not JSON: fall through.
  }
  return "";
}

/** An HTTP status from the API → the message the cell shows. */
function errorMessageFor(status, body) {
  if (status === 401) {
    return "Ansvisor rejected the API key: it may be wrong or revoked. Set it again in Ansvisor › Set API key.";
  }
  if (status === 404) {
    return "Brand not found for this API key. =ANSVISOR_BRANDS() lists the brands it can read.";
  }
  if (status === 429) {
    return "Too many requests to Ansvisor right now. Try again in a minute.";
  }
  var detail = apiErrorText(body);
  if (status === 400 || status === 403) {
    return (
      "Ansvisor: " + (detail || "the request was refused (" + status + ").")
    );
  }
  return "Ansvisor API error (" + status + "). Try again in a minute.";
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    DEFAULT_PERIOD: DEFAULT_PERIOD,
    MAX_PERIOD_DAYS: MAX_PERIOD_DAYS,
    PROMPT_SORTS: PROMPT_SORTS,
    CITATION_SOURCES: CITATION_SOURCES,
    parsePeriod: parsePeriod,
    buildUrl: buildUrl,
    isBrandId: isBrandId,
    resolveBrandId: resolveBrandId,
    parseLimit: parseLimit,
    parseChoice: parseChoice,
    cellNumber: cellNumber,
    visibilityFromSummary: visibilityFromSummary,
    mentionsFromSummary: mentionsFromSummary,
    citationsFromSummary: citationsFromSummary,
    shareOfVoiceFromComparison: shareOfVoiceFromComparison,
    brandsTable: brandsTable,
    promptsTable: promptsTable,
    topDomainsTable: topDomainsTable,
    errorMessageFor: errorMessageFor,
  };
}
