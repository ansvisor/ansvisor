---
title: Volume analysis runs on its own
route: /dashboard/prompts/tracked
keywords: [volumes tab, prompt volumes, prompt insights, analyze volumes, analyze new prompts, refresh volumes, re-analyze keywords, similar topics, high opportunity prompts, volume analysis, where is volumes]
synonyms: [prompt volume, search demand, keyword volume, insights tab, volumes page]
plan: all
updated: 2026-12-14
last_checked: 2026-12-14
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
The **Volumes** tab of the **Prompts** page (named **Insights** before) and its **Similar Topics** page were removed on 14 December 2026. Their links open **Tracked Prompts**.

## Nothing to analyze by hand

Volume analysis now runs on its own every night, so there is no **Analyze Volumes**, **Analyze New Prompts**, **Refresh Volumes** or **Re-analyze Keywords** button any more:

- A tracked prompt with no volume gets one: Ansvisor picks its keywords, from its own words and broader ones that feed it, and reads their monthly Google searches.
- When a brand's volumes are over six months old, their Google searches are read again.

A prompt you add today usually has its volume the next day. A brand that adds a very large number of prompts at once may wait more than one night. Paused prompts aren't analyzed.

## Where you see it

A prompt's Google searches set its level in the **Demand** column of **Tracked Prompts**: **High**, **Medium** or **Low**, compared with your other prompts, or **Not enough data** before its first analysis. The column shows no number of AI searches, and neither does a prompt's own page.
