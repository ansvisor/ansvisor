# Ansvisor for Power BI

Power Query (M) queries that read the [Public Metrics API](https://docs.ansvisor.com/api-reference/metrics) into Power BI, plus a step-by-step guide to build a one-page AI visibility report from them: visibility trend, share of voice against competitors, top cited domains and a prompt table.

Everything here is plain text, so it can be reviewed and diffed. The binary template (`.pbit`) is built from these files in Power BI Desktop; see [Make the template](#make-the-template-pbit).

- Read-only: the queries only send `GET` requests to `/api/v1/*` with your own API key.
- Your key stays a parameter. It is never written into these files, and it should be empty in any template you share.
- Data goes from Ansvisor straight to your Power BI. Nothing else is called.

## What's in the folder

| File                                 | What it is                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `queries/ApiKey.pq`                  | Parameter: your API key (`ans_…`). Empty by default.                             |
| `queries/BaseUrl.pq`                 | Parameter: `https://app.ansvisor.com`, or a self-hosted web app's address.       |
| `queries/BrandId.pq`                 | Parameter: the brand to report on.                                               |
| `queries/DaysBack.pq`                | Parameter: the report window in days, ending today (UTC). Default 90.            |
| `queries/AnswersDaysBack.pq`         | Parameter: the window of the `Answers` query. Default 7.                         |
| `queries/AnsvisorGet.pq`             | Function: one API request, with the key header, readable errors and 429 retries. |
| `queries/DateWindow.pq`              | Helper: `date_from` / `date_to` built from `DaysBack`.                           |
| `queries/Brands.pq`                  | Table: the brands your key can read (to find `BrandId`).                         |
| `queries/VisibilitySummary.pq`       | Table: one row of KPIs for the window.                                           |
| `queries/VisibilityTrend.pq`         | Table: one row per day: visibility, answers, mentions, citations.                |
| `queries/CompetitorComparisonRaw.pq` | Staging (don't load): the competitor comparison response.                        |
| `queries/Competitors.pq`             | Table: the brand and each competitor, one row each.                              |
| `queries/ShareOfVoiceByPlatform.pq`  | Table: share of voice per AI platform.                                           |
| `queries/CitationsRaw.pq`            | Staging (don't load): the citations response.                                    |
| `queries/CitationDomains.pq`         | Table: the 200 most cited domains.                                               |
| `queries/CitationUrls.pq`            | Table: the 200 most cited pages.                                                 |
| `queries/CitationSourceTypes.pq`     | Table: citations by source type.                                                 |
| `queries/PromptPerformance.pq`       | Table: per-prompt results (the 100 prompts with the most answers).               |
| `queries/Answers.pq`                 | Table (optional): every answer of the last `AnswersDaysBack` days, paged.        |
| `queries.test.mjs`                   | Checks every query against `docs/api-reference/openapi.yaml`.                    |

## Which endpoint feeds each table

| Table                                                    | Endpoint                            | Paging                                                   |
| -------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------- |
| `Brands`                                                 | `GET /api/v1/brands`                | None: all brands in one response.                        |
| `VisibilitySummary`                                      | `GET /api/v1/visibility-summary`    | None.                                                    |
| `VisibilityTrend`                                        | `GET /api/v1/visibility-trend`      | None: one bucket per day.                                |
| `Competitors`, `ShareOfVoiceByPlatform`                  | `GET /api/v1/competitor-comparison` | None.                                                    |
| `CitationDomains`, `CitationUrls`, `CitationSourceTypes` | `GET /api/v1/citations`             | None: `limit=200`, the most the endpoint returns.        |
| `PromptPerformance`                                      | `GET /api/v1/prompt-performance`    | None: `limit=100` is the maximum and there is no offset. |
| `Answers`                                                | `GET /api/v1/answers`               | Cursor: follows `next_cursor` until it is `null`.        |

There is no separate mentions endpoint: daily brand mentions are `VisibilityTrend[total_mentions]`, mentions per competitor are in `Competitors`, and mentions per answer are in `Answers[brand_mentions]`.

## Build the report in Power BI Desktop

You need Power BI Desktop (Windows) and an API key: in Ansvisor, open **Settings › MCP & API Keys**, click **New key** and copy the `ans_…` token. It is shown only once.

### 1. Add the queries

1. Open Power BI Desktop and a blank report. Go to **Home › Transform data** to open Power Query.
2. For each file in `queries/`, in this order (parameters first, then `AnsvisorGet` and `DateWindow`, then the tables): **Home › New source › Blank query**, then **Advanced editor**, paste the file's content and click **Done**.
3. Rename the query to the file name without `.pq` (for example `VisibilityTrend`). The names matter: queries refer to each other by name.
4. Fill in the parameters: paste your key into `ApiKey`, check `BaseUrl`, and leave `BrandId` empty for now.
5. Select `Brands`. Power BI asks how to connect to the base URL: pick **Anonymous** (the key travels in the query's own header) and set the privacy level to **Organizational**. Copy the `id` of your brand into `BrandId`.
6. Right-click `CompetitorComparisonRaw`, `CitationsRaw`, `DateWindow` and `AnsvisorGet` and clear **Enable load**: they feed other queries and aren't tables of their own. Do the same for `Answers` if you don't need answer-level data.
7. **Home › Close & Apply**.

### 2. Lay out the page

One page, 16:9, called **AI visibility**:

```
┌────────────┬────────────┬────────────┬────────────┐
│ AI Vis.    │ 7-day      │ Mentions   │ Share of   │   cards
│ (window)   │ change     │            │ voice      │
├────────────┴────────────┴────────────┴────────────┤
│ Visibility trend (line: date × AI visibility,     │   line chart
│ columns: mentions)                                 │
├──────────────────────────┬─────────────────────────┤
│ Share of voice vs rivals │ Share of voice by        │   bar charts
│ (Competitors)            │ platform                 │
├──────────────────────────┼─────────────────────────┤
│ Top cited domains        │ Prompt table             │   tables
│ (CitationDomains)        │ (PromptPerformance)      │
└──────────────────────────┴─────────────────────────┘
```

- **Cards:** `Window AI Visibility`, `Visibility 7d Change`, `Mentions`, `Brand Share of Voice %` (measures below).
- **Visibility trend:** a line and clustered column chart. X axis `VisibilityTrend[date]`, line `VisibilityTrend[ai_visibility_score]` (average), columns `VisibilityTrend[total_mentions]` (sum).
- **Share of voice vs rivals:** a clustered bar chart. Y axis `Competitors[name]`, X axis `Share of Mentions %`, sorted descending. Colour by `Competitors[is_brand]` so the brand stands out.
- **Share of voice by platform:** a clustered bar chart. Y axis `ShareOfVoiceByPlatform[platform]`, X axis `ShareOfVoiceByPlatform[sov_pct]` (average).
- **Top cited domains:** a table with `domain`, `category`, `total_citations`, `usage_pct`, sorted by `total_citations`. Add a slicer on `category` to show only your own domain (`you`), competitors, or third parties.
- **Prompt table:** a table with `prompt_text`, `topic_name`, `answers`, `avg_visibility`, `total_mentions`, `total_citations`, sorted by `avg_visibility`.

The API computes each table over the whole window (`DaysBack`), so a date slicer only filters `VisibilityTrend` and `Answers`. Change `DaysBack` (**Transform data › Edit parameters**) to look at a different window.

### 3. Add the measures

Create them with **Modeling › New measure**. Put them in `VisibilityTrend` (or a measures table of your own).

```dax
Window AI Visibility =
// The dashboard's Visibility number for the whole window.
MAX ( VisibilitySummary[ai_visibility_score] )

Latest Day AI Visibility =
VAR LastDay =
    CALCULATE (
        MAX ( VisibilityTrend[date] ),
        NOT ISBLANK ( VisibilityTrend[ai_visibility_score] )
    )
RETURN
    CALCULATE ( MAX ( VisibilityTrend[ai_visibility_score] ), VisibilityTrend[date] = LastDay )

Visibility 7d Change =
// Average of the last 7 days minus the average of the 7 days before.
VAR LastDay = CALCULATE ( MAX ( VisibilityTrend[date] ), ALL ( VisibilityTrend ) )
VAR Last7 =
    CALCULATE (
        AVERAGE ( VisibilityTrend[ai_visibility_score] ),
        FILTER (
            ALL ( VisibilityTrend ),
            VisibilityTrend[date] > LastDay - 7 && VisibilityTrend[date] <= LastDay
        )
    )
VAR Prev7 =
    CALCULATE (
        AVERAGE ( VisibilityTrend[ai_visibility_score] ),
        FILTER (
            ALL ( VisibilityTrend ),
            VisibilityTrend[date] > LastDay - 14 && VisibilityTrend[date] <= LastDay - 7
        )
    )
RETURN
    IF ( NOT ISBLANK ( Last7 ) && NOT ISBLANK ( Prev7 ), Last7 - Prev7 )

Mentions =
SUM ( VisibilityTrend[total_mentions] )

Citations =
SUM ( VisibilityTrend[total_citations] )

Share of Mentions % =
// Each row's share of all mentions in the Competitors table (brand included).
DIVIDE (
    SUM ( Competitors[total_mentions] ),
    CALCULATE ( SUM ( Competitors[total_mentions] ), ALL ( Competitors ) )
) * 100

Brand Share of Voice % =
DIVIDE (
    CALCULATE ( SUM ( Competitors[total_mentions] ), Competitors[is_brand] = TRUE () ),
    CALCULATE ( SUM ( Competitors[total_mentions] ), ALL ( Competitors ) )
) * 100

Own Domain Citation Share % =
DIVIDE (
    CALCULATE ( SUM ( CitationDomains[total_citations] ), CitationDomains[category] = "you" ),
    CALCULATE ( SUM ( CitationDomains[total_citations] ), ALL ( CitationDomains ) )
) * 100

Prompts With Answers =
// All prompts with answers in the window; PromptPerformance lists the top 100.
MAX ( PromptPerformance[prompts_in_window] )

Answers Mentioning Brand % =
DIVIDE (
    COUNTROWS ( FILTER ( Answers, Answers[brand_mentions] > 0 ) ),
    COUNTROWS ( Answers )
) * 100
```

`Window AI Visibility` is the number to quote: it is computed by Ansvisor over the whole window, exactly as the dashboard does. An average of daily scores (`AVERAGE ( VisibilityTrend[ai_visibility_score] )`) is close to it, but not the same.

## Scheduled refresh

Ansvisor tracks each brand once a day, so **refresh once a day**. More often reads the same numbers again. Pick a time a few hours after 03:00 in the brand's time zone, when the day's tracking has finished.

1. **File › Publish** the report to a workspace.
2. In the Power BI service, open the semantic model's **Settings**.
3. **Data source credentials › Edit credentials** for the Ansvisor web address: authentication **Anonymous**, privacy level **Organizational**, and tick **Skip test connection**. The key is sent by the queries themselves, as a header.
4. **Parameters:** paste your key into `ApiKey` and check `BrandId`, `BaseUrl` and `DaysBack`.
5. **Refresh:** turn on scheduled refresh, frequency **Daily**, one time slot.

A self-hosted Ansvisor must be reachable from the Power BI service for scheduled refresh; otherwise use an on-premises data gateway.

### Keeping the key safe

- Anyone who can edit the semantic model can see its parameters. Use a key for this report only, so you can revoke it on its own in **Settings › MCP & API Keys** without breaking other tools.
- A `.pbix` file keeps parameter values. Don't share a `.pbix` that has your key in it; share a template with `ApiKey` empty.
- Never put the key into a query's text. Leave it in the `ApiKey` parameter.

## Limits

- Each key may make 120 requests a minute. A full refresh makes about 6 requests, plus one per 500 answers for `Answers`. `AnsvisorGet` waits for `Retry-After` and tries again (up to 3 times) when the limit is reached.
- `PromptPerformance` returns at most 100 prompts; the endpoint has no further pages. `Prompts With Answers` shows how many there are in all.
- `CitationDomains` and `CitationUrls` hold the 200 most cited rows; the endpoint returns no more.
- `Answers` leaves out the full answer text, which can be longer than Power BI keeps in a cell. Add `response` to its column list if you need it.
- On a self-hosted install, `BaseUrl` is your web app's address (for example `https://ansvisor.example.com`), without a trailing slash.

## Make the template (`.pbit`)

A maintainer builds the template from these files, so the binary always matches the reviewed text:

1. Build the report as above, in Power BI Desktop.
2. Load it once with a real key and check every visual shows data.
3. Clear the `ApiKey` and `BrandId` parameter values (**Transform data › Edit parameters**) and **Close & Apply**.
4. **File › Export › Power BI template**, description "Ansvisor AI visibility (Public Metrics API)". Save it as `integrations/power-bi/Ansvisor.pbit`.
5. Open the `.pbit` to check it asks for `ApiKey`, `BaseUrl`, `BrandId` and `DaysBack`, and loads.

### Why there's no Power BI project (`.pbip`) folder

A `.pbip` project is text, but its semantic model (TMDL) and report definition (PBIR) are written by Power BI Desktop, with ids and layout metadata that must agree with each other. A hand-written one can't be checked without Desktop and may not open. Once a maintainer has built the report, **File › Save as › Power BI project** gives a valid folder that can be committed here (without `.pbi/localSettings.json` and `.pbi/cache.abf`, which hold local state and data).

## Test

```bash
node --test integrations/power-bi/
```

The test reads `docs/api-reference/openapi.yaml` and checks that every query calls a path the spec has, sends only query parameters that path accepts, and that no file holds an API key.
