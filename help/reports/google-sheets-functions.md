---
title: Pull numbers into Google Sheets
route: /dashboard/settings/api-keys
keywords: [Google Sheets, spreadsheet, custom functions, live numbers, Apps Script]
synonyms: [visibility in a spreadsheet, numbers in a cell, Sheets formulas, KPI sheet, client report sheet]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/google-sheets.mdx, integrations/google-sheets/README.md]
---
Ansvisor's custom functions for Google Sheets put live AI visibility numbers into any cell, so a client report or a weekly KPI sheet updates itself. You add them to your own spreadsheet as an Apps Script project, from the integrations folder of the Ansvisor repository on GitHub.

## Set up

1. In the sheet, open **Extensions › Apps Script**, paste in the project's files and reload the sheet. An **Ansvisor** menu appears.
2. In **Settings › MCP & API Keys**, click **New key**, give it a name and click **Create**. Copy the key now: it is shown only once.
3. In the sheet, choose **Ansvisor › Set API key**, paste the key and allow the script when Google asks. **Ansvisor › Test connection** confirms it works.

The key is kept in the script's settings, never in a cell. The spreadsheet's owner sets it.

## Functions

Each function takes the brand's name and a period, such as the last 7 or 30 days, a range of days, or all time.

- **ANSVISOR_VISIBILITY**: the brand's Visibility score, as the dashboard shows it.
- **ANSVISOR_MENTIONS** and **ANSVISOR_CITATIONS**: how often AI answers mention the brand and cite its site.
- **ANSVISOR_SHARE_OF_VOICE**: share of voice against competitors, overall or for one platform.
- **ANSVISOR_PROMPTS** and **ANSVISOR_TOP_DOMAINS**: tables of the best prompts and the most cited domains.
- **ANSVISOR_BRANDS**: the brands the key can read.

## Good to know

- Each answer is kept for an hour, so a sheet that recalculates often doesn't ask Ansvisor again each time.
- A missing or revoked key, an unknown brand or a period that can't be read each show their own message in the cell.
- A key belongs to its creator's organization: only that organization's brands can be read.
- Revoking the key in **Settings › MCP & API Keys** stops the functions at once.
