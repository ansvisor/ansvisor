# Weekly AI visibility report (GitHub Actions)

[`weekly-visibility.yml`](weekly-visibility.yml) is an example workflow for **your own repository**. Every Monday it reads the [Ansvisor Metrics API](https://docs.ansvisor.com/api-reference/metrics) and writes your brand's AI visibility for the last 7 days to the job summary:

- AI visibility score, share of voice, mentions, citations and answers, with the change against the week before
- The top 3 competitors by share of voice
- The top 5 domains AI answers cite

It can also open an issue with the report, or commit it to `ansvisor-reports/<date>.md`.

It uses `curl` and `jq`, which every GitHub-hosted Ubuntu runner has, so there is nothing to install. It makes 5 API requests a run.

## Setup

1. In Ansvisor, open **Settings → MCP & API Keys** and create an API key. It starts with `ans_` and is shown only once.
2. Find your brand's id. It is the `id` in `GET /api/v1/brands`:

   ```bash
   curl "https://app.ansvisor.com/api/v1/brands" -H "Authorization: Bearer ans_..."
   ```

3. In your GitHub repository, open **Settings → Secrets and variables → Actions**:
   - On the **Secrets** tab, add `ANSVISOR_API_KEY` with the key.
   - On the **Variables** tab, add `ANSVISOR_BRAND_ID` with the brand's id.
4. Copy `weekly-visibility.yml` to `.github/workflows/` in your repository and push it.
5. Open **Actions → Ansvisor weekly visibility → Run workflow** to try it now. The report is on the run's summary page.

That is the whole setup.

### Optional variables

| Variable                 | Default                    | What it does                                                                     |
| ------------------------ | -------------------------- | -------------------------------------------------------------------------------- |
| `ANSVISOR_BASE_URL`      | `https://app.ansvisor.com` | Your web app's URL, for a self-hosted install                                    |
| `ANSVISOR_OPEN_ISSUE`    | not set                    | `true` opens an issue with the report on every scheduled run                     |
| `ANSVISOR_COMMIT_REPORT` | not set                    | `true` commits the report to `ansvisor-reports/<date>.md` on every scheduled run |

When you run the workflow by hand, the **Also open an issue** and **Also commit the report** boxes do the same for that run.

To change the day or time, edit the `cron` line. It is in UTC.

## Permissions

The workflow's token can only read the repository. The job that opens an issue gets `issues: write`, and the job that commits gets `contents: write`. Each of those jobs runs only when you turn it on.

## Your API key

- The key is read from the `ANSVISOR_API_KEY` secret. GitHub masks secrets in logs.
- The script hands the key to `curl` in a header file, so it is not in the command line either.
- The script never prints the key and does not use `set -x`. Keep it that way if you edit the workflow.
- The key can only read metrics. It acts as the person who created it, for the brands they may use.

## Example report

The numbers below are made up.

```markdown
## AI visibility: Acme

Last 7 days (2026-12-14 to 2026-12-20), compared with the 7 days before (2026-12-07 to 2026-12-13).

| Metric                      | Last 7 days | Previous 7 days |   Change |
| --------------------------- | ----------: | --------------: | -------: |
| AI visibility score (0-100) |        21.4 |            18.0 |     +3.4 |
| Share of voice              |       38.2% |           35.0% | +3.2 pts |
| Mentions                    |          31 |              25 |       +6 |
| Citations                   |          12 |               9 |       +3 |
| AI answers                  |          40 |              38 |       +2 |

### Top competitors by share of voice

1. Rival Co: 21.8% (12 mentions)
2. Other Brand: 12.7% (7 mentions)
3. Third Name: 7.3% (4 mentions)

### Top cited domains

| Domain     | Source | Citations | Answers citing |
| ---------- | ------ | --------: | -------------: |
| acme.com   | you    |         9 |              7 |
| reddit.com | forum  |         5 |              4 |
```

If the brand has no AI answers in the last 7 days, the report says so instead of showing the tables. A week with no answers shows `n/a` in the comparison.

## How the numbers are computed

| Row                                                  | Endpoint and field                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| AI visibility score, mentions, citations, AI answers | `visibility-summary`: `totals.aiVisibilityScore`, `totalMentions`, `totalCitations`, `resultCount` |
| Share of voice                                       | `competitor-comparison`: `share_of_voice.overall_sov_pct`                                          |
| Top competitors                                      | `competitor-comparison`: a competitor's `total_mentions` over all brand and competitor mentions    |
| Top cited domains                                    | `citations` with `limit=5`: `top_domains`                                                          |

Both windows are whole UTC days: the 7 days up to yesterday, and the 7 days before them.

## With the `ansvisor` CLI

The [`ansvisor` CLI](../cli/README.md) reads the same endpoints, for example `ansvisor visibility --brand "$ANSVISOR_BRAND_ID" --json`. It is not on npm yet, so this example uses `curl`. Once it is published, a step can run it with `npx ansvisor` and `ANSVISOR_API_KEY` in `env`.

## Tests

```bash
node --test integrations/github-actions/
```

The tests run the workflow's report script against a local fake API. They need `bash`, `curl` and `jq`.
