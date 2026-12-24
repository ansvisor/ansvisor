---
title: Connect Tableau
route: /dashboard/settings/api-keys
keywords: [Tableau, web data connector, Tableau extract, scheduled refresh]
synonyms: [Tableau Desktop, Tableau Cloud, visibility in my own dashboard, connect a BI tool]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/tableau.mdx]
---

Tableau can load your AI visibility from Ansvisor with your own API key. A connector adds four tables to Tableau: daily visibility, how you compare with competitors, share of voice on each AI platform and the websites AI answers cite most. The connector and its install steps are in the Ansvisor documentation, under Guides › Tableau.

## Connect

1. In **Settings › MCP & API Keys**, click **New key**, give it a name such as "Tableau" and click **Create**. Copy the key now: it is shown only once.
2. Install the Ansvisor connector in Tableau Desktop.
3. Paste the key, load your brands, pick one, choose the dates and connect.

## Refresh

Ansvisor tracks each brand once a day, so refresh the Tableau extract once a day, a few hours after tracking has run. With "last days" chosen, the dates move forward with each refresh.

## Good to know

- Tableau keeps the key in its own credential store; it is never saved in the workbook.
- Use a key for Tableau only. Revoking it in **Settings › MCP & API Keys** stops the refresh at once, without touching your other tools.
- The share of voice to quote is the one on your brand's row; Ansvisor works it out the same way as the dashboard.
