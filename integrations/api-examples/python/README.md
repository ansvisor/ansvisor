# Export AI visibility data to CSV (Python)

`ansvisor_export.py` lists your brands and, for one brand and date range, writes two CSV files:

- `visibility-trend.csv`: one row per day, from the [Metrics API](https://docs.ansvisor.com/api-reference/metrics) `visibility-trend` endpoint
- `prompt-performance.csv`: one row per prompt, from the `prompt-performance` endpoint (up to 100 prompts, most visible first)

It uses only the Python standard library, so it runs on Python 3.9 or newer with no `pip install`.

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
python integrations/api-examples/python/ansvisor_export.py
```

Export one brand for a date range into the `out` folder:

```bash
python integrations/api-examples/python/ansvisor_export.py --brand-id <brand-uuid> --from 2026-12-01 --to 2026-12-07 --out-dir out
```

| Flag           | Description                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `--brand-id`   | The brand's id from the brand list. Leave it out to list your brands.                                   |
| `--from`       | First day, inclusive, `YYYY-MM-DD` (UTC). Default: 29 days before `--to`.                               |
| `--to`         | Last day, inclusive, `YYYY-MM-DD` (UTC). Default: yesterday (UTC).                                      |
| `--out-dir`    | Folder for the two CSV files. Default: the current folder.                                              |

Run `--help` for the same list.

## Output columns

`visibility-trend.csv`: `date`, `ai_visibility_score` (the dashboard's Visibility number, 0-100), `result_count`, `total_mentions`, `total_citations`, `avg_competitor_score`.

`prompt-performance.csv`: `prompt_id`, `prompt_text`, `topic_name`, `result_count`, `ai_visibility_score`, `coverage_pct`, `avg_visibility`, `total_mentions`, `total_citations`, `avg_competitor_score`.

## Example output

The numbers below are illustrative. The run is for one day, so each file has one row.

```text
$ python ansvisor_export.py --brand-id <brand-uuid> --from 2026-12-01 --to 2026-12-01 --out-dir out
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
| `404 Not Found ... (Brand not found)`     | The brand id is not in your organization. List your brands again.            |
| `4xx ... from <endpoint>`                 | The message from the API is shown in brackets. Fix the flag it names.       |
| `5xx server error`                        | Ansvisor failed to answer. Try again later.                                 |
| `cannot reach <url>`                      | Check `ANSVISOR_BASE_URL` and your network.                                 |

## Test against a local install

The script works the same against a local quickstart install. Start Ansvisor locally as described in the [quickstart](https://docs.ansvisor.com/self-host/quickstart), create an API key in that install, then run:

```bash
export ANSVISOR_BASE_URL=http://localhost:3000
export ANSVISOR_API_KEY=ans_...
python integrations/api-examples/python/ansvisor_export.py
```

## Tests

The tests run the script against a local fake server, so they need neither a live install nor a key:

```bash
python integrations/api-examples/python/test_ansvisor_export.py
```
