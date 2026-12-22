# Weekly AI visibility summary (Node.js)

`weekly-summary.mjs` prints a Markdown summary of how your brand did in AI answers this week, against the week before. Run it from cron or CI, or paste the output into a report.

It calls the [Metrics API](https://docs.ansvisor.com/api-reference/metrics) `visibility-summary` and `competitor-comparison` endpoints for the last 7 complete UTC days and the 7 days before them. It prints:

- AI visibility score, mentions, citations and share of voice, with the change against last week
- The top 3 competitors by share of voice

It needs Node.js 20 or newer. It has no dependencies, so there is no `npm install`.

## Setup

1. Create an API key in Ansvisor under **Settings → MCP & API Keys**. The key starts with `ans_` and is shown only once.
2. Find the brand ID. It is the `id` of your brand in `GET /api/v1/brands`:

   ```bash
   curl "https://app.ansvisor.com/api/v1/brands" -H "Authorization: Bearer ans_..."
   ```

## Environment variables

| Variable            | Required | Description                                                                                              |
| ------------------- | :------: | -------------------------------------------------------------------------------------------------------- |
| `ANSVISOR_API_KEY`  |   Yes    | Your API key (`ans_...`)                                                                                 |
| `ANSVISOR_BRAND_ID` |   Yes    | The brand's UUID                                                                                         |
| `ANSVISOR_BASE_URL` |    No    | Web app URL. Defaults to `https://app.ansvisor.com`. Set it to your own install's URL when self-hosting. |

## Run it

```bash
ANSVISOR_API_KEY=ans_... ANSVISOR_BRAND_ID=<brand-uuid> node integrations/api-examples/node/weekly-summary.mjs
```

To send it every Monday at 08:00 UTC with cron:

```cron
0 8 * * 1 ANSVISOR_API_KEY=ans_... ANSVISOR_BRAND_ID=<brand-uuid> node /path/to/weekly-summary.mjs >> /var/log/ansvisor-weekly.md
```

## Example output

The numbers below are illustrative.

```markdown
# AI visibility: Acme

Last 7 days (2026-12-14 to 2026-12-20), compared with the 7 days before (2026-12-07 to 2026-12-13).

| Metric                      | Last 7 days | Previous 7 days | Change   |
| --------------------------- | ----------- | --------------- | -------- |
| AI visibility score (0-100) | 21.4        | 18.0            | +3.4     |
| Mentions                    | 31          | 25              | +6       |
| Citations                   | 12          | 9               | +3       |
| Share of voice              | 38.2%       | 35.0%           | +3.2 pts |

## Top competitors by share of voice

1. Rival Co: 14.9% (12 mentions)
2. Other Brand: 8.3% (7 mentions)
3. Third Name: 5.0% (4 mentions)
```

If the brand has no AI answers in the last 7 days, the script prints a short note instead of the table.

## How the numbers are computed

- **Share of voice** for a competitor is its mentions divided by all brand and competitor mentions in the window. The ranking is the same as by mentions. The brand's figure is the API's `share_of_voice.overall_sov_pct`, which uses the same denominator.
- **Reconciliation:** the brand total also counts mentions of competitors that are no longer tracked for the brand, but the list shows only tracked competitors. So the listed shares can add up to less than 100% minus the brand's share.
- **Change** is this week minus last week. It shows `n/a` when a week has no answers.

## Tests

```bash
node --test integrations/api-examples/node/weekly-summary.test.mjs
```

The tests run the script against a local fake server, so they do not need a live Ansvisor install.
