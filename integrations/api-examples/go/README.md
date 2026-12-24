# Export AI visibility data to CSV (Go)

`ansvisor_export.go` lists your brands and, for one brand and date range, writes two CSV files:

- `visibility-trend.csv`: one row per day, from the [Metrics API](https://docs.ansvisor.com/api-reference/metrics) `visibility-trend` endpoint
- `prompt-performance.csv`: one row per prompt, from the `prompt-performance` endpoint (up to 100 prompts, most visible first)

It uses only the Go standard library, so it needs Go 1.22 or newer and no `go get`.

## Setup

1. Create an API key in Ansvisor under **Settings → MCP & API Keys**. The key starts with `ans_` and is shown only once.
2. Export it in your shell:

   ```bash
   export ANSVISOR_API_KEY=ans_...
   ```

## Environment variables

| Variable            | Required | Description                                                                                              |
| ------------------- | :------: | -------------------------------------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY`  |   Yes    | Your API key (`ans_...`)                                                                                 |
| `ANSVISOR_BASE_URL` |    No    | Web app URL. Defaults to `https://app.ansvisor.com`. Set it to your own install's URL when self-hosting. |

## Run it

From this folder (`integrations/api-examples/go`), list your brands and their ids:

```bash
go run .
```

Export one brand for a date range into the `out` folder:

```bash
go run . -brand-id <brand-uuid> -from 2026-12-01 -to 2026-12-07 -out-dir out
```

| Flag         | Description                                                                             |
| ------------ | --------------------------------------------------------------------------------------- |
| `-brand-id`  | The brand's id from the brand list. Leave it out to list your brands.                   |
| `-from`      | First day, inclusive, `YYYY-MM-DD` (UTC). Default: 29 days before `-to`.                |
| `-to`        | Last day, inclusive, `YYYY-MM-DD` (UTC). Default: yesterday (UTC).                      |
| `-out-dir`   | Folder for the two CSV files. Default: the current folder.                              |

Run `go run . -h` for the same list.

## Output columns

`visibility-trend.csv`: `date`, `ai_visibility_score` (the dashboard's Visibility number, 0-100), `result_count`, `total_mentions`, `total_citations`, `avg_competitor_score`.

`prompt-performance.csv`: `prompt_id`, `prompt_text`, `topic_name`, `result_count`, `avg_visibility`, `total_mentions`, `total_citations`, `avg_competitor_score`. The endpoint does not return the per-prompt AI Visibility Score or coverage, so those columns are not written.

## Example output

The numbers below are illustrative. The run is for one day, so each file has one row.

```text
$ go run . -brand-id <brand-uuid> -from 2026-12-01 -to 2026-12-01 -out-dir out
Wrote 1 row(s) to out/visibility-trend.csv
Wrote 1 row(s) to out/prompt-performance.csv
```

```csv
date,ai_visibility_score,result_count,total_mentions,total_citations,avg_competitor_score
2026-12-01,21.4,4,3,1,39
```

## Errors

| Message                                   | What to do                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY is not set`             | Export the key (see Setup).                                                 |
| `401 Unauthorized`                        | The key is wrong, or it was revoked. Create a new one.                      |
| `4xx ... from <endpoint> (<detail>)`      | The API's message is in brackets. Fix the flag it names.                    |
| `5xx server error`                        | Ansvisor failed to answer. Try again later.                                 |
| `cannot reach <url>`                      | Check `ANSVISOR_BASE_URL` and your network.                                 |

## Tests

The tests run against an `httptest` fake server, so they need neither a live install nor a key:

```bash
go -C integrations/api-examples/go test ./...
```
