# Export AI visibility data to CSV (Go)

`main.go` lists your brands and, for one brand and date range, writes two CSV files:

- `visibility-trend.csv`: one row per day, from the [Metrics API](https://docs.ansvisor.com/api-reference/metrics) `visibility-trend` endpoint
- `prompt-performance.csv`: one row per prompt, from the `prompt-performance` endpoint (up to 100 prompts, most visible first)

It uses only the Go standard library, so it runs on Go 1.22 or newer with no third-party modules.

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

List your brands and their ids:

```bash
cd integrations/api-examples/go && go run .
```

Export one brand for a date range into the `out` folder:

```bash
cd integrations/api-examples/go && go run . -brand-id <brand-uuid> -from 2026-12-01 -to 2026-12-07 -out-dir out
```

| Flag        | Description                                                              |
| ----------- | ------------------------------------------------------------------------ |
| `-brand-id` | The brand's id from the brand list. Leave it out to list your brands.    |
| `-from`     | First day, inclusive, `YYYY-MM-DD` (UTC). Default: 29 days before `-to`. |
| `-to`       | Last day, inclusive, `YYYY-MM-DD` (UTC). Default: yesterday (UTC).       |
| `-out-dir`  | Folder for the two CSV files. Default: the current folder.               |

Run `-help` for the same list. Go's flag package also accepts `--brand-id` with two dashes. To build one binary, run `go build -o ansvisor-export .` in this folder.

## Output columns

`visibility-trend.csv`: `date`, `ai_visibility_score` (the dashboard's Visibility number, 0-100), `result_count`, `total_mentions`, `total_citations`, `avg_competitor_score`.

`prompt-performance.csv`: `prompt_id`, `prompt_text`, `topic_name`, `result_count`, `avg_visibility`, `total_mentions`, `total_citations`, `avg_competitor_score`.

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

| Message                               | What to do                                                            |
| ------------------------------------- | --------------------------------------------------------------------- |
| `ANSVISOR_API_KEY is not set`         | Export the key (see Setup).                                           |
| `401 Unauthorized`                    | The key is wrong, or it was revoked. Create a new one.                |
| `404 Not Found ... (Brand not found)` | The brand id is not in your organization. List your brands again.     |
| `4xx ... from <endpoint>`             | The message from the API is shown in brackets. Fix the flag it names. |
| `5xx server error`                    | Ansvisor failed to answer. Try again later.                           |
| `cannot reach <url>`                  | Check `ANSVISOR_BASE_URL` and your network.                           |

## Test against a local install

The script works the same against a local quickstart install. Start Ansvisor locally as described in the [quickstart](https://docs.ansvisor.com/self-host/quickstart), create an API key in that install, then run:

```bash
export ANSVISOR_BASE_URL=http://localhost:3000
export ANSVISOR_API_KEY=ans_...
cd integrations/api-examples/go && go run .
```

## Tests

The tests run the program against a local fake server (`net/http/httptest`), so they need neither a live install nor a key:

```bash
cd integrations/api-examples/go && go test ./...
```
