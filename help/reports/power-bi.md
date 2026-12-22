---
title: Connect Power BI
route: /dashboard/settings/api-keys
keywords: [Power BI, Power Query, report template, scheduled refresh]
synonyms: [Microsoft Power BI, visibility in my own dashboard, connect a BI tool, PBI report]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/power-bi.mdx]
---
Power BI can read your AI visibility from Ansvisor with your own API key. One report page then shows the visibility trend, your share of voice against competitors, the most cited domains and how each prompt performs, next to the rest of your Power BI data. The queries and the build steps are in the Ansvisor documentation, under Guides › Power BI.

## Connect

1. In **Settings › MCP & API Keys**, click **New key**, give it a name such as "Power BI" and click **Create**. Copy the key now: it is shown only once.
2. In Power BI Desktop, add the Ansvisor queries and paste the key into the API key parameter.
3. Load the brand list, pick your brand, and build the report page.

## Refresh

Ansvisor tracks each brand once a day, so refresh the report once a day, a few hours after tracking has run. Refreshing more often shows the same numbers.

## Good to know

- Use a key for Power BI only. Revoking it in **Settings › MCP & API Keys** stops the report's refresh at once, without touching your other tools.
- Never share a Power BI file that still holds your key; share a template with the key left empty.
- The report covers the number of days you choose, 90 by default. The AI Visibility Score it shows for that period is the same as the dashboard's.
