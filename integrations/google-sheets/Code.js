/**
 * Ansvisor custom functions for Google Sheets.
 *
 * Pulls live numbers from the read-only Public Metrics API (`/api/v1/*`, see
 * docs → API Reference → Metrics API) into any cell, for example
 * `=ANSVISOR_VISIBILITY("Acme"; "30d")`. Authenticates with the user's own
 * Ansvisor API key (Settings → MCP & API Keys, prefix `ans_`), kept in the
 * script's user properties and never in a cell.
 *
 * Apps Script project bound to a spreadsheet: paste Code.js, Helpers.js and
 * appsscript.json into Extensions → Apps Script, or push them with clasp.
 * Self-hosters: change BASE_URL below AND the urlFetchWhitelist entry in
 * appsscript.json to your web app's origin.
 *
 * The pure helpers (period parsing, URL building, response → cell mapping)
 * live in Helpers.js, which Helpers.test.js tests with `node --test`.
 */

var BASE_URL = "https://app.ansvisor.com";
var KEY_PROPERTY = "ansvisor.apiKey";
/** A sheet recalculates often: one API call per function and arguments an hour. */
var CACHE_TTL_SECONDS = 3600;
/** CacheService caps a value at 100 KB; bigger responses skip the cache. */
var CACHE_MAX_CHARS = 90000;

// ─── Menu ────────────────────────────────────────────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Ansvisor")
    .addItem("Set API key", "setApiKey")
    .addItem("Test connection", "testConnection")
    .addSeparator()
    .addItem("Remove API key", "removeApiKey")
    .addToUi();
}

function onInstall() {
  onOpen();
}

function setApiKey() {
  var ui = SpreadsheetApp.getUi();
  var result = ui.prompt(
    "Ansvisor API key",
    "Paste an API key from Ansvisor (Settings › MCP & API Keys, starts with ans_). " +
      "It is kept in your script properties, never in a cell.",
    ui.ButtonSet.OK_CANCEL,
  );
  if (result.getSelectedButton() !== ui.Button.OK) return;

  var key = result.getResponseText().trim();
  if (key.indexOf("ans_") !== 0) {
    ui.alert(
      "That doesn't look like an Ansvisor API key: it starts with ans_.",
    );
    return;
  }
  var check = whoami(key);
  if (!check.ok) {
    ui.alert(check.message);
    return;
  }
  PropertiesService.getUserProperties().setProperty(KEY_PROPERTY, key);
  ui.alert(
    "Connected to " +
      (check.identity.organizationName || "Ansvisor") +
      ". Your =ANSVISOR_… functions can read its brands now.",
  );
}

function testConnection() {
  var ui = SpreadsheetApp.getUi();
  var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
  if (!key) {
    ui.alert("No API key yet. Use Ansvisor › Set API key first.");
    return;
  }
  var check = whoami(key);
  ui.alert(
    check.ok
      ? "Connected to " + (check.identity.organizationName || "Ansvisor") + "."
      : check.message,
  );
}

function removeApiKey() {
  PropertiesService.getUserProperties().deleteProperty(KEY_PROPERTY);
  SpreadsheetApp.getUi().alert("The Ansvisor API key was removed.");
}

/** GET /api/v1/whoami with a key; never cached, never logs the key. */
function whoami(key) {
  var response = UrlFetchApp.fetch(BASE_URL + "/api/v1/whoami", {
    headers: { Authorization: "Bearer " + key },
    muteHttpExceptions: true,
  });
  var status = response.getResponseCode();
  if (status === 200) {
    return { ok: true, identity: JSON.parse(response.getContentText()) };
  }
  return {
    ok: false,
    message: errorMessageFor(status, response.getContentText()),
  };
}

// ─── API helper ──────────────────────────────────────────────────────────────

/**
 * GET an /api/v1 path with the stored key and cache the parsed JSON for an
 * hour. The cache key hashes the URL with the API key, so two keys never
 * share an entry. Throws an Error whose message the cell shows.
 */
function apiGet(path, params) {
  var key = PropertiesService.getUserProperties().getProperty(KEY_PROPERTY);
  if (!key) {
    throw new Error(
      "No Ansvisor API key. Set it in the menu: Ansvisor › Set API key.",
    );
  }

  var url = buildUrl(BASE_URL, path, params);
  var cache = CacheService.getScriptCache();
  var cacheKey =
    "ansvisor:" +
    Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        url + "|" + key,
        Utilities.Charset.UTF_8,
      ),
    );
  var cached = cache.get(cacheKey);
  if (cached) return JSON.parse(cached);

  var response = UrlFetchApp.fetch(url, {
    headers: { Authorization: "Bearer " + key },
    muteHttpExceptions: true,
  });
  var status = response.getResponseCode();
  var body = response.getContentText();
  if (status !== 200) throw new Error(errorMessageFor(status, body));

  if (body.length < CACHE_MAX_CHARS) {
    cache.put(cacheKey, body, CACHE_TTL_SECONDS);
  }
  return JSON.parse(body);
}

/** A brand name or id → the id; a name needs the (cached) brand list. */
function brandIdFor(brand) {
  if (isBrandId(brand)) return resolveBrandId(brand, []);
  return resolveBrandId(brand, apiGet("/api/v1/brands", {}).brands);
}

function windowParams(brand, period) {
  var dates = parsePeriod(period, new Date());
  return {
    brand_id: brandIdFor(brand),
    date_from: dates.date_from,
    date_to: dates.date_to,
  };
}

// ─── Custom functions ────────────────────────────────────────────────────────

/**
 * The brands your Ansvisor API key can read: name, id, region.
 *
 * @return A table with a header row.
 * @customfunction
 */
function ANSVISOR_BRANDS() {
  return brandsTable(apiGet("/api/v1/brands", {}));
}

/**
 * The brand's AI Visibility Score (0–100), the dashboard's Visibility number.
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @return The score, or empty when there are no answers yet.
 * @customfunction
 */
function ANSVISOR_VISIBILITY(brand, period) {
  return visibilityFromSummary(
    apiGet("/api/v1/visibility-summary", windowParams(brand, period)),
  );
}

/**
 * How often AI answers mentioned the brand in the period.
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @return The number of mentions.
 * @customfunction
 */
function ANSVISOR_MENTIONS(brand, period) {
  return mentionsFromSummary(
    apiGet("/api/v1/visibility-summary", windowParams(brand, period)),
  );
}

/**
 * How often AI answers cited the brand's own site in the period.
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @return The number of citations.
 * @customfunction
 */
function ANSVISOR_CITATIONS(brand, period) {
  return citationsFromSummary(
    apiGet("/api/v1/visibility-summary", windowParams(brand, period)),
  );
}

/**
 * The brand's share of voice against its competitors, in percent (0–100).
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @param {string} platform Optional: one platform only, e.g. "chatgpt".
 * @return The share of voice in percent.
 * @customfunction
 */
function ANSVISOR_SHARE_OF_VOICE(brand, period, platform) {
  return shareOfVoiceFromComparison(
    apiGet("/api/v1/competitor-comparison", windowParams(brand, period)),
    platform,
  );
}

/**
 * The brand's prompts with their visibility, mentions, citations and answers.
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @param {string} sortBy Optional: "visibility" (default), "mentions", "citations" or "appearances".
 * @param {number} limit Optional: how many prompts, 1–100 (default 10).
 * @return A table with a header row, best first.
 * @customfunction
 */
function ANSVISOR_PROMPTS(brand, period, sortBy, limit) {
  var params = windowParams(brand, period);
  params.sort_by = parseChoice(sortBy, PROMPT_SORTS, "visibility", "Sort");
  params.limit = parseLimit(limit, 10, 100);
  return promptsTable(apiGet("/api/v1/prompt-performance", params));
}

/**
 * The domains AI answers cite most around the brand.
 *
 * @param {string} brand The brand's name or id.
 * @param {string} period "7d", "30d" (default), "all" or "2026-11-01:2026-11-30".
 * @param {string} source Optional: "all" (default), "owned", "competitor" or "external".
 * @param {number} limit Optional: how many domains, 1–200 (default 10).
 * @return A table with a header row, most cited first.
 * @customfunction
 */
function ANSVISOR_TOP_DOMAINS(brand, period, source, limit) {
  var params = windowParams(brand, period);
  params.source_filter = parseChoice(source, CITATION_SOURCES, "all", "Source");
  params.limit = parseLimit(limit, 10, 200);
  return topDomainsTable(apiGet("/api/v1/citations", params));
}
