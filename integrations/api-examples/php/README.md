# Export AI visibility data to CSV (PHP)

`ansvisor_export.php` lists your brands and, for one brand and date range, writes two CSV files:

- `visibility-trend.csv`: one row per day, from the [Metrics API](https://docs.ansvisor.com/api-reference/metrics) `visibility-trend` endpoint
- `prompt-performance.csv`: one row per prompt, from the `prompt-performance` endpoint (up to 100 prompts, most visible first)

It uses only the PHP standard library (streams, no cURL extension, no Composer), so it runs on PHP 8.1 or newer.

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
php integrations/api-examples/php/ansvisor_export.php
```

Export one brand for a date range into the `out` folder:

```bash
php integrations/api-examples/php/ansvisor_export.php --brand-id <brand-uuid> --from 2026-12-01 --to 2026-12-07 --out-dir out
```

| Flag           | Description                                                                                             |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| `--brand-id`   | The brand's id from the brand list. Leave it out to list your brands.                                   |
| `--from`       | First day, inclusive, `YYYY-MM-DD` (UTC). Default: 29 days before `--to`.                               |
| `--to`         | Last day, inclusive, `YYYY-MM-DD` (UTC). Default: yesterday (UTC).                                      |
| `--out-dir`    | Folder for the two CSV files. Default: the current folder.                                              |

## Output columns

`visibility-trend.csv`: `date`, `ai_visibility_score` (the dashboard's Visibility number, 0-100), `result_count`, `total_mentions`, `total_citations`, `avg_competitor_score`.

`prompt-performance.csv`: `prompt_id`, `prompt_text`, `topic_name`, `result_count`, `avg_visibility`, `total_mentions`, `total_citations`, `avg_competitor_score`. The endpoint does not return the per-prompt AI Visibility Score or coverage, so those columns are not written.

## Errors

| Message                                   | What to do                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY is not set`             | Export the key (see Setup).                                                 |
| `401 Unauthorized`                        | The key is wrong, or it was revoked. Create a new one.                      |
| `4xx ... from <endpoint> (<detail>)`      | The API's message is in brackets. Fix the flag it names.                    |
| `5xx server error`                        | Ansvisor failed to answer. Try again later.                                 |
| `cannot reach <url>`                      | Check `ANSVISOR_BASE_URL` and your network.                                 |

## Tests

The test script checks argument parsing, error messages and the CSV output with a fake transport. It makes no network calls and needs no key:

```bash
php integrations/api-examples/php/ansvisor_export_test.php
```
