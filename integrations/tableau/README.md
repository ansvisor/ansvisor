# Ansvisor for Tableau

A Tableau [Web Data Connector 3.0](https://help.tableau.com/current/api/webdataconnector/en-us/index.html) (Tableau Connector SDK, "taco") that reads the [Public Metrics API](https://docs.ansvisor.com/api-reference/metrics) into Tableau: daily AI visibility, competitor comparison and share of voice, and the most cited domains, for one brand and date range.

- Read-only: the connector only sends `GET` requests to `/api/v1/*` with your own API key.
- Your key goes to Tableau's credential store (the connector's `secrets`). Tableau leaves secrets out of saved workbooks and keeps them in Tableau Server's keychain. The key is never put in the workbook, in a URL or in these files.
- Data goes from Ansvisor straight to Tableau. Nothing else is called.

> **Heads-up:** Tableau has marked the WDC 3.0 framework as deprecated and says it will be removed with Tableau 26.3. The connector works with the Tableau versions that still load `.taco` connectors. The mapping logic in `connector/lib/ansvisor.mjs` has no Tableau code in it, so it can move to whatever replaces WDC 3.0.

## What's in the folder

| File                                    | What it is                                                                                    |
| --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `connector/connector.json`              | The connector's manifest: name, allowed host (`https://app.ansvisor.com/`, `GET` only), auth. |
| `connector/app/`                        | The connection dialog: address, API key, brand list and dates.                                |
| `connector/handlers/AnsvisorFetcher.js` | Sends one API request per table group, with the key from `secrets` and 429 retries.           |
| `connector/handlers/AnsvisorParser.js`  | Turns each response into its Tableau tables.                                                  |
| `connector/lib/ansvisor.mjs`            | The requests, the response → table mapping, the date window and the retry, without Tableau.   |
| `connector.test.mjs`                    | Tests for the mapping (with the examples in the API docs), the requests and the retry.        |

## Tables

Each refresh makes three requests: one per endpoint. Every table has `Brand ID` and `Brand`, so you can union extracts of several brands.

### Daily visibility

`GET /api/v1/visibility-trend?granularity=day`: one row per UTC day.

| Column                | Type    | From                            |
| --------------------- | ------- | ------------------------------- |
| `Date`                | date    | `buckets[].date`                |
| `AI Visibility Score` | decimal | `buckets[].ai_visibility_score` |
| `Answers`             | integer | `buckets[].result_count`        |
| `Mentions`            | integer | `buckets[].total_mentions`      |
| `Citations`           | integer | `buckets[].total_citations`     |

`AI Visibility Score` is the dashboard's Visibility number for that day (0–100), empty on a day without answers.

### Competitor comparison

`GET /api/v1/competitor-comparison`: the brand's row first, then one row per tracked competitor, over the whole date range.

| Column                 | Type    | From                                                                    |
| ---------------------- | ------- | ----------------------------------------------------------------------- |
| `Date from`, `Date to` | date    | the window that was read                                                |
| `Name`                 | text    | `brand.name`, `competitors[].name`                                      |
| `Is brand`             | boolean | `true` on the brand's own row                                           |
| `Competitor ID`        | text    | `competitors[].competitor_id` (empty on the brand row)                  |
| `Competitor type`      | text    | `competitors[].type`                                                    |
| `AI Visibility Score`  | decimal | `ai_visibility_score`                                                   |
| `Mentions`             | integer | `total_mentions`                                                        |
| `Share of mentions %`  | decimal | the row's mentions ÷ all rows' mentions × 100                           |
| `Citations`            | integer | `total_citations`                                                       |
| `Answers appearing in` | integer | `appearance_count`                                                      |
| `Prompts visible in`   | integer | `visible_prompts`                                                       |
| `Prompts with answers` | integer | `prompt_count`, the same on every row                                   |
| `Share of voice %`     | decimal | `share_of_voice.overall_sov_pct`, on the brand row only: quote this one |

### Share of voice by platform

From the same competitor-comparison response (`share_of_voice.by_platform[]`): one row per AI platform.

| Column                 | Type    | From                  |
| ---------------------- | ------- | --------------------- |
| `Date from`, `Date to` | date    | the window            |
| `Platform`             | text    | `platform`            |
| `Model`                | text    | `model_used`          |
| `Brand mentions`       | integer | `brand_mentions`      |
| `Competitor mentions`  | integer | `competitor_mentions` |
| `Share of voice %`     | decimal | `sov_pct`             |

### Citations by domain

`GET /api/v1/citations?source_filter=all&limit=200`: the 200 most cited domains, most cited first.

| Column                 | Type    | From                                                                                                                                       |
| ---------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `Date from`, `Date to` | date    | the window                                                                                                                                 |
| `Domain`               | text    | `top_domains[].domain`                                                                                                                     |
| `Category`             | text    | `category`: `you` (your own domain), `competitor`, `news`, `forum`, `social`, `review`, `institutional`, `editorial`, `corporate`, `other` |
| `Citations`            | integer | `total_citations`                                                                                                                          |
| `Answers citing`       | integer | `results_citing`                                                                                                                           |
| `Usage %`              | decimal | `usage_pct`                                                                                                                                |
| `Platforms`            | text    | `models`, joined with commas                                                                                                               |

## Install

You need Tableau Desktop 2023.3 or later, Node.js 18+, Java 11+ (for `taco pack`) and an API key: in Ansvisor, open **Settings › MCP & API Keys**, click **New key** and copy the `ans_…` token. It is shown only once. Use a key for Tableau only, so you can revoke it on its own.

1. Install the Tableau Connector SDK toolkit, with the tag that matches your Tableau version:

   ```bash
   npm install -g @tableau/taco-toolkit
   ```

2. Build and pack the connector:

   ```bash
   cd integrations/tableau/connector
   taco build
   taco pack
   ```

   This writes `ansvisor.taco`.

3. Copy `ansvisor.taco` into **My Tableau Repository › Connectors** (Documents/My Tableau Repository/Connectors on macOS and Windows). A connector you packed yourself isn't signed, so start Tableau with signature checks off for it, or sign it with `jarsigner` as Tableau's [packaging guide](https://help.tableau.com/current/api/webdataconnector/en-us/docs/wdc_packaging.html) describes:

   ```bash
   # macOS
   /Applications/Tableau\ Desktop\ <version>.app/Contents/MacOS/Tableau -DDisableVerifyConnectorPluginSignature=true
   ```

   While you work on the connector, `taco run Desktop` starts Tableau with it loaded.

### Self-hosted Ansvisor

`connector.json` allows only `https://app.ansvisor.com/`. Tableau refuses any other host, so for a self-hosted install change the `permission.api` key to your web app's address (for example `"https://ansvisor.example.com/": ["GET"]`) before `taco build`, and enter the same address in the dialog.

## Connect

1. In Tableau Desktop: **Connect › To a Server › Ansvisor AI Visibility**.
2. Check **Ansvisor address**, paste your **API key** and click **Load brands**.
3. Pick the **Brand**.
4. Pick the dates: **Last 90 days** (the window moves with each refresh) or a fixed **From** / **To** range. Days are UTC, like the API.
5. Click **Connect**. Tableau shows the four tables; drag the ones you need onto the canvas. They don't join on a key: use relationships on `Brand ID`, or one table per sheet.

## A first worksheet

- **Visibility over time:** `Daily visibility`. Columns `Date` (exact date, continuous), Rows `AVG(AI Visibility Score)`; add `SUM(Mentions)` as a dual axis bar.
- **Share of voice vs competitors:** `Competitor comparison`. Rows `Name`, Columns `SUM(Share of mentions %)`, Color `Is brand`, sorted descending.
- **Share of voice by platform:** `Share of voice by platform`. Rows `Platform`, Columns `AVG(Share of voice %)`.
- **Top cited domains:** `Citations by domain`. Rows `Domain`, Columns `SUM(Citations)`, Color `Category`; filter on `Category` = `you` to see your own site.

<!-- TODO: add a screenshot of the sample worksheet, taken in Tableau Desktop with a real key. -->

## Refresh

Ansvisor tracks each brand once a day, so **refresh once a day**, a few hours after 03:00 in the brand's time zone. Use an extract and schedule its refresh on Tableau Server or Cloud; with **Last N days** the window moves forward each time. The key stays in Tableau's credential store; it is not part of the published data source's file.

## Limits

- Each key may make 120 requests a minute; a refresh makes three. On a `429` the connector waits and tries again, up to three times. The connection dialog waits for the `Retry-After` the API sends. The refresh itself runs in Tableau's sandbox, which can't read response headers, so it waits the API's full minute instead.
- `Citations by domain` holds the 200 most cited domains, the most the endpoint returns.
- The competitor tables and the citations cover the whole date range at once; only `Daily visibility` has one row per day.
- Revoking the key in **Settings › MCP & API Keys** stops the refresh at once: edit the connection and enter a new key.

## Test

```bash
node --test integrations/tableau/
```

The test maps the examples in `docs/api-reference/metrics.mdx` and responses shaped like `docs/api-reference/openapi.yaml` to Tableau rows, checks every request against the spec's paths and parameters, checks the 429 retry, and that no file holds an API key. It needs no Tableau install.
