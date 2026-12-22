---
title: Connect Grafana
route: /dashboard/settings/api-keys
keywords: [Grafana, dashboard, Infinity, share of voice, API key]
synonyms: [visibility in Grafana, my own dashboard, connect a BI tool, monitoring board]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/grafana.mdx]
---

Ansvisor has a ready-made Grafana dashboard for your AI visibility. It shows the AI Visibility Score, share of voice against competitors, mentions by platform, the most cited domains and AI traffic, and Grafana's time picker sets the dates for every chart. Grafana reads your data with the Infinity data source and an Ansvisor API key.

## Connect

1. In **Settings › MCP & API Keys**, click **New key**, give it a name and click **Create**. Copy the key now: it is shown only once.
2. In Grafana, install the Infinity plugin and add an Infinity data source. Choose Bearer Token sign-in, paste the key, and add your Ansvisor address to the allowed hosts.
3. Import the Ansvisor dashboard file from the Grafana guide in the documentation, then pick a brand at the top.

## Good to know

- The key stays in Grafana's data source, stored encrypted. The dashboard file holds no key, so it can be shared.
- A key belongs to its creator: only the brands that person can use appear in the brand list.
- Revoking the key in **Settings › MCP & API Keys** stops the dashboard at once.
- AI traffic stays empty until the tracking snippet is on your site.
